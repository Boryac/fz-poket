package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"net/http"
	"strings"
	"sync"
	"time"

	"fzd/internal/auth"
	"fzd/internal/battle"
	"fzd/internal/engineclient"
	"fzd/internal/store"
)

// battleAPIError carries the HTTP status/code for battle errors.
type battleAPIError struct {
	status  int
	code    string
	message string
}

func (e *battleAPIError) Error() string { return e.message }

func newBattleError(status int, code, message string) error {
	return &battleAPIError{status: status, code: code, message: message}
}

type battleClient struct {
	playerID string
	ch       chan []byte
	once     sync.Once
}

func (c *battleClient) close() {
	c.once.Do(func() { close(c.ch) })
}

type queueEntry struct {
	playerID       string
	name           string
	characterID    string
	characterName  string
	stake          battle.Stake
	loadoutCardIDs []string
	loadoutTags    [][]string
	joinedAt       time.Time
}

type activeRoom struct {
	room       *battle.Room
	players    [2]string
	entries    [2]*queueEntry
	bot        *battle.BotController
	settled    bool
	acked      [2]bool
	rematch    *rematchState
	result     [2]battleResultView
	finishedAt time.Time
	// settleFails 记录结算落库的连续失败次数，达到上限后强制放弃对局。
	settleFails int
	// settling 标记结算已在进行（引擎调用在锁外），防止 tick 重复调度。
	settling bool
	// disconnectedAt marks a dropped SSE connection while the match is live.
	// A grace period lets the player refresh/reconnect before auto-forfeit.
	disconnectedAt [2]time.Time
}

// battleDisconnectGrace keeps an opponent from waiting forever on a player
// who closed the page mid-match.
const battleDisconnectGrace = 20 * time.Second

// battleDefaultBotTimeout is how long a player waits in queue before an AI opponent steps in.
const battleDefaultBotTimeout = 30 * time.Second

// 结算兜底：引擎/落库每次调用 3 秒超时，连续 3 次失败强制放弃对局并释放赌注，
// 避免内存房间、playerRoom、DB playing 行与 battle_stakes 被永久占用。
const (
	battleSettleTimeout  = 3 * time.Second
	battleSettleMaxFails = 3
)

type battleHub struct {
	mu     sync.Mutex
	store  *store.Store
	engine *engineclient.Client
	bank   *battle.QuestionBank
	rng    *rand.Rand

	config     *engineclient.BattleConfig
	configAt   time.Time
	botTimeout time.Duration

	clients    map[string]*battleClient
	queue      []*queueEntry   // unified queue: any stake rarity can match any human
	inFlight   map[string]bool // players transitioning from queue pop to room creation
	rooms      map[string]*activeRoom
	playerRoom map[string]string
	// questionHistory 记录每个玩家历史用过的题（内存级）：跨局优先抽未用题。
	questionHistory map[string]map[string]bool
}

func newBattleHub(s *store.Store, engine *engineclient.Client, bank *battle.QuestionBank) *battleHub {
	h := &battleHub{
		store:           s,
		engine:          engine,
		bank:            bank,
		rng:             rand.New(rand.NewPCG(uint64(time.Now().UnixNano()), uint64(time.Now().UnixNano()>>1))),
		botTimeout:      battleDefaultBotTimeout,
		clients:         map[string]*battleClient{},
		queue:           nil,
		inFlight:        map[string]bool{},
		rooms:           map[string]*activeRoom{},
		playerRoom:      map[string]string{},
		questionHistory: map[string]map[string]bool{},
	}
	go h.run()
	return h
}

func (h *battleHub) run() {
	ticker := time.NewTicker(200 * time.Millisecond)
	defer ticker.Stop()
	for now := range ticker.C {
		h.tick(now)
	}
}

func (h *battleHub) tick(now time.Time) {
	h.mu.Lock()
	// 1. Check 30s queue timeout -> spawn AI opponent outside lock.
	var timedOut []*queueEntry
	kept := h.queue[:0]
	for _, entry := range h.queue {
		if h.clients[entry.playerID] == nil {
			continue // prune disconnected ghost entries
		}
		if now.Sub(entry.joinedAt) >= h.botTimeout && !h.inFlight[entry.playerID] {
			h.inFlight[entry.playerID] = true
			timedOut = append(timedOut, entry)
		} else {
			kept = append(kept, entry)
		}
	}
	h.queue = kept

	// 2. Drive active rooms, disconnects, bot answers, rematch windows, and GC.
	for _, ar := range h.rooms {
		if ar.settled {
			h.tickRematchLocked(ar, now)
			bothAcked := ar.acked[0] && (ar.acked[1] || battle.IsBotPlayerID(ar.players[1]))
			if bothAcked || (!ar.finishedAt.IsZero() && now.Sub(ar.finishedAt) > 2*time.Minute) {
				delete(h.rooms, ar.room.ID)
				for _, id := range ar.players {
					if h.playerRoom[id] == ar.room.ID {
						delete(h.playerRoom, id)
					}
				}
			}
			continue
		}
		if !ar.room.Finished {
			for i, pid := range ar.players {
				if battle.IsBotPlayerID(pid) {
					continue
				}
				if !ar.disconnectedAt[i].IsZero() && now.Sub(ar.disconnectedAt[i]) > battleDisconnectGrace {
					ar.room.Forfeit(i, now)
					ar.disconnectedAt[i] = time.Time{}
					h.broadcastRoomLocked(ar)
					break
				}
			}
		}
		if ar.bot != nil && !ar.room.Finished {
			if shouldAnswer, opt := ar.bot.Step(ar.room, now, h.rng); shouldAnswer && ar.room.Current != nil {
				if err := ar.room.Answer(ar.bot.BotIndex, ar.room.Current.Question.ID, opt, now); err == nil {
					h.broadcastRoomLocked(ar)
				}
			}
		}
		if ar.room.Tick(now) {
			h.broadcastRoomLocked(ar)
		}
		if ar.room.Finished && !ar.settled && !ar.settling {
			// 锁外结算：引擎 HTTP 调用不持锁，不阻塞其他对局。
			ar.settling = true
			go h.settleRoomAsync(ar)
		}
	}
	h.mu.Unlock()

	for _, entry := range timedOut {
		go h.startBotMatch(context.Background(), entry)
	}
}

// Config returns the cached engine rule table.
func (h *battleHub) Config(ctx context.Context) (*engineclient.BattleConfig, error) {
	h.mu.Lock()
	if h.config != nil && time.Since(h.configAt) < time.Minute {
		cfg := h.config
		h.mu.Unlock()
		return cfg, nil
	}
	h.mu.Unlock()

	cfg, err := h.engine.BattleConfig()
	if err != nil {
		return nil, newBattleError(http.StatusServiceUnavailable, "battle_engine_unavailable", "对战规则服务暂不可用")
	}
	h.mu.Lock()
	h.config = cfg
	h.configAt = time.Now()
	h.mu.Unlock()
	return cfg, nil
}

func characterByID(cfg *engineclient.BattleConfig, id string) *engineclient.BattleCharacter {
	for i := range cfg.Characters {
		if cfg.Characters[i].ID == id {
			return &cfg.Characters[i]
		}
	}
	return nil
}

func stakeRuleByRarity(cfg *engineclient.BattleConfig, rarity string) *engineclient.BattleStakeRule {
	for i := range cfg.StakeRules {
		if strings.EqualFold(cfg.StakeRules[i].Rarity, rarity) {
			return &cfg.StakeRules[i]
		}
	}
	return nil
}

// resolveStake validates a client wager against the card catalog and engine rules.
func resolveStake(input []battleStakeInput, cfg *engineclient.BattleConfig) (battle.Stake, error) {
	loadContent()
	if len(input) == 0 {
		return battle.Stake{}, newBattleError(http.StatusBadRequest, "battle_invalid_stake", "请选择赌注卡牌")
	}
	byDef := map[string]int{}
	total := 0
	rarity := ""
	for _, item := range input {
		if item.Copies <= 0 {
			return battle.Stake{}, newBattleError(http.StatusBadRequest, "battle_invalid_stake", "赌注数量无效")
		}
		def, ok := cardsByID[item.CardDefID]
		if !ok {
			return battle.Stake{}, newBattleError(http.StatusBadRequest, "battle_invalid_stake", "赌注卡牌不存在")
		}
		if rarity == "" {
			rarity = def.Rarity
		} else if !strings.EqualFold(rarity, def.Rarity) {
			return battle.Stake{}, newBattleError(http.StatusBadRequest, "battle_invalid_stake", "赌注必须使用同一稀有度的卡牌")
		}
		byDef[def.ID] += item.Copies
		total += item.Copies
	}
	rule := stakeRuleByRarity(cfg, rarity)
	if rule == nil {
		return battle.Stake{}, newBattleError(http.StatusBadRequest, "battle_invalid_stake", "该稀有度不能作为赌注")
	}
	if total != rule.Copies {
		return battle.Stake{}, newBattleError(http.StatusBadRequest, "battle_invalid_stake", fmt.Sprintf("%s 赌注需要 %d 张卡牌", rarity, rule.Copies))
	}
	cards := make([]battle.StakeCard, 0, len(byDef))
	for defID, copies := range byDef {
		cards = append(cards, battle.StakeCard{CardDefID: defID, Copies: copies})
	}
	return battle.Stake{Cards: cards, Rarity: rule.Rarity, Copies: total, Draws: rule.Draws}, nil
}

func (h *battleHub) findQueueEntryLocked(playerID string) *queueEntry {
	for _, item := range h.queue {
		if item.playerID == playerID {
			return item
		}
	}
	return nil
}

func (h *battleHub) removeQueueEntryLocked(playerID string) bool {
	removed := false
	next := h.queue[:0]
	for _, item := range h.queue {
		if item.playerID == playerID {
			removed = true
		} else {
			next = append(next, item)
		}
	}
	h.queue = next
	return removed
}

func (h *battleHub) buildQueueEntry(ctx context.Context, cfg *engineclient.BattleConfig, playerID, characterID string, input []battleStakeInput, loadoutCardIDs []string, loadoutTags [][]string) (*queueEntry, error) {
	characterID = strings.TrimSpace(characterID)
	if characterID == "none" {
		characterID = ""
	}
	var characterName string
	if characterID != "" {
		character := characterByID(cfg, characterID)
		if character == nil {
			return nil, newBattleError(http.StatusBadRequest, "battle_invalid_character", "角色不存在")
		}
		inv, err := h.store.GetInventory(ctx, playerID)
		if err != nil {
			return nil, err
		}
		if inv["partner-"+character.ID] <= 0 {
			return nil, newBattleError(http.StatusForbidden, "battle_character_locked", "需先在商店兑换该伙伴")
		}
		characterID = character.ID
		characterName = character.Name
	} else {
		characterName = "全题库"
	}
	stake, err := resolveStake(input, cfg)
	if err != nil {
		return nil, err
	}
	owned, err := h.store.AvailableStakeCards(ctx, playerID)
	if err != nil {
		return nil, err
	}
	for _, card := range stake.Cards {
		if owned[card.CardDefID] < card.Copies {
			return nil, newBattleError(http.StatusConflict, "battle_not_enough_cards", "赌注卡牌数量不足")
		}
	}
	name := playerID
	if account, err := h.store.AccountByPlayer(ctx, playerID); err == nil && account.Username != "" {
		name = account.Username
	}
	return &queueEntry{
		playerID:       playerID,
		name:           name,
		characterID:    characterID,
		characterName:  characterName,
		stake:          stake,
		loadoutCardIDs: loadoutCardIDs,
		loadoutTags:    loadoutTags,
		joinedAt:       time.Now(),
	}, nil
}

// JoinQueue validates the player's wager and either pairs with any connected
// waiting human player (cross-rarity allowed) or joins the unified queue.
func (h *battleHub) JoinQueue(ctx context.Context, playerID, characterID string, input []battleStakeInput, loadoutCardIDs []string, loadoutTags [][]string) error {
	cfg, err := h.Config(ctx)
	if err != nil {
		return err
	}
	entry, err := h.buildQueueEntry(ctx, cfg, playerID, characterID, input, loadoutCardIDs, loadoutTags)
	if err != nil {
		return err
	}

	h.mu.Lock()
	if h.clients[playerID] == nil {
		h.mu.Unlock()
		return newBattleError(http.StatusConflict, "battle_not_connected", "请先连接对战服务")
	}
	if h.inFlight[playerID] {
		h.mu.Unlock()
		return newBattleError(http.StatusConflict, "battle_already_in_match", "正在进入对局")
	}
	if matchID, inRoom := h.playerRoom[playerID]; inRoom {
		ar := h.rooms[matchID]
		if ar != nil && !ar.settled {
			h.mu.Unlock()
			return newBattleError(http.StatusConflict, "battle_already_in_match", "你已在对局中")
		}
		if ar != nil {
			h.ackResultLocked(ar, playerID, time.Now())
		}
		delete(h.playerRoom, playerID)
	}
	if h.findQueueEntryLocked(playerID) != nil {
		h.mu.Unlock()
		return newBattleError(http.StatusConflict, "battle_already_in_queue", "你已在匹配队列中")
	}

	// Prune disconnected entries and pick a random connected opponent.
	var candidates []*queueEntry
	kept := h.queue[:0]
	for _, q := range h.queue {
		if h.clients[q.playerID] == nil {
			continue
		}
		kept = append(kept, q)
		if !h.inFlight[q.playerID] {
			candidates = append(candidates, q)
		}
	}
	h.queue = kept

	var opponent *queueEntry
	if len(candidates) > 0 {
		opponent = candidates[h.rng.IntN(len(candidates))]
		h.removeQueueEntryLocked(opponent.playerID)
		h.inFlight[opponent.playerID] = true
		h.inFlight[entry.playerID] = true
	} else {
		h.queue = append(h.queue, entry)
		h.sendToLocked(playerID, "queue", map[string]any{
			"inQueue":       true,
			"since":         entry.joinedAt.UnixMilli(),
			"characterId":   entry.characterID,
			"characterName": entry.characterName,
			"stake":         entry.stake,
		})
		h.mu.Unlock()
		_ = h.store.LogBattleQueueJoin(ctx, playerID)
		return nil
	}
	h.mu.Unlock()
	_ = h.store.LogBattleQueueJoin(ctx, playerID)

	if err := h.startMatch(ctx, cfg, opponent, entry); err != nil {
		h.mu.Lock()
		delete(h.inFlight, opponent.playerID)
		delete(h.inFlight, entry.playerID)
		if h.clients[opponent.playerID] != nil {
			h.queue = append([]*queueEntry{opponent}, h.queue...)
			h.sendToLocked(opponent.playerID, "error", map[string]any{"code": "battle_match_failed", "message": "匹配失败，已重新入队"})
		}
		if h.clients[entry.playerID] != nil {
			h.queue = append(h.queue, entry)
			h.sendToLocked(entry.playerID, "queue", map[string]any{
				"inQueue":       true,
				"since":         entry.joinedAt.UnixMilli(),
				"characterId":   entry.characterID,
				"characterName": entry.characterName,
				"stake":         entry.stake,
			})
			h.sendToLocked(entry.playerID, "error", map[string]any{"code": "battle_match_failed", "message": "匹配启动失败，已重新入队"})
		}
		h.mu.Unlock()
		return nil
	}
	return nil
}

func (h *battleHub) startMatch(ctx context.Context, cfg *engineclient.BattleConfig, a, b *queueEntry) error {
	suffix, err := auth.NewPlayerID()
	if err != nil {
		return err
	}
	matchID := "bt-" + suffix
	m := &store.BattleMatch{
		ID:         matchID,
		PlayerA:    a.playerID,
		PlayerB:    b.playerID,
		NameA:      a.name,
		NameB:      b.name,
		CharacterA: a.characterID,
		CharacterB: b.characterID,
		StakeA:     storeCards(a.stake),
		StakeB:     storeCards(b.stake),
		CreatedAt:  time.Now().Unix(),
	}
	if err := h.store.CreateMatchAndReserveStakesTx(ctx, m, true, true); err != nil {
		return fmt.Errorf("锁定赌注失败: %w", err)
	}
	players := [2]*battle.Player{
		battlePlayer(cfg, a),
		battlePlayer(cfg, b),
	}
	rng := rand.New(rand.NewPCG(uint64(time.Now().UnixNano()), uint64(time.Now().UnixNano()>>1)))

	h.mu.Lock()
	seeded := map[string]bool{}
	for _, pid := range []string{a.playerID, b.playerID} {
		for id := range h.questionHistory[pid] {
			seeded[id] = true
		}
	}
	h.mu.Unlock()

	room, err := battle.NewRoom(matchID, ruleSetFromConfig(cfg), h.bank, players, rng.IntN(2), rng, time.Now(), seeded)
	if err != nil {
		_ = h.store.AbandonBattleMatch(ctx, matchID)
		return err
	}
	ar := &activeRoom{room: room, players: [2]string{a.playerID, b.playerID}, entries: [2]*queueEntry{a, b}}
	h.mu.Lock()
	delete(h.inFlight, a.playerID)
	delete(h.inFlight, b.playerID)
	h.rooms[matchID] = ar
	h.playerRoom[a.playerID] = matchID
	h.playerRoom[b.playerID] = matchID
	now := time.Now()
	if h.clients[a.playerID] == nil {
		ar.disconnectedAt[0] = now
	}
	if h.clients[b.playerID] == nil {
		ar.disconnectedAt[1] = now
	}
	h.sendToLocked(a.playerID, "matched", map[string]any{
		"matchId":             matchID,
		"room":                room.Snapshot(0, now),
		"opponent":            opponentView(room, 0),
		"opponentStakeRarity": b.stake.Rarity,
	})
	h.sendToLocked(b.playerID, "matched", map[string]any{
		"matchId":             matchID,
		"room":                room.Snapshot(1, now),
		"opponent":            opponentView(room, 1),
		"opponentStakeRarity": a.stake.Rarity,
	})
	h.mu.Unlock()
	return nil
}

func (h *battleHub) startBotMatch(ctx context.Context, human *queueEntry) {
	cfg, err := h.Config(ctx)
	if err != nil {
		h.mu.Lock()
		delete(h.inFlight, human.playerID)
		h.sendToLocked(human.playerID, "error", map[string]any{"code": "battle_match_failed", "message": "匹配超时，请重试"})
		h.mu.Unlock()
		return
	}
	suffix, err := auth.NewPlayerID()
	if err != nil {
		h.mu.Lock()
		delete(h.inFlight, human.playerID)
		h.mu.Unlock()
		return
	}
	matchID := "bt-" + suffix
	rng := rand.New(rand.NewPCG(uint64(time.Now().UnixNano()), uint64(time.Now().UnixNano()>>1)))
	botPlayer := battle.NewBotPlayer(cfg, human.stake, rng)

	m := &store.BattleMatch{
		ID:         matchID,
		PlayerA:    human.playerID,
		PlayerB:    botPlayer.ID,
		NameA:      human.name,
		NameB:      botPlayer.Name,
		CharacterA: human.characterID,
		CharacterB: botPlayer.CharacterID,
		StakeA:     storeCards(human.stake),
		StakeB:     storeCards(human.stake),
		CreatedAt:  time.Now().Unix(),
	}
	if err := h.store.CreateMatchAndReserveStakesTx(ctx, m, true, false); err != nil {
		h.mu.Lock()
		delete(h.inFlight, human.playerID)
		h.sendToLocked(human.playerID, "error", map[string]any{"code": "battle_match_failed", "message": "锁定赌注失败"})
		h.mu.Unlock()
		return
	}

	h.mu.Lock()
	seeded := map[string]bool{}
	for id := range h.questionHistory[human.playerID] {
		seeded[id] = true
	}
	h.mu.Unlock()

	players := [2]*battle.Player{
		battlePlayer(cfg, human),
		botPlayer,
	}
	room, err := battle.NewRoom(matchID, ruleSetFromConfig(cfg), h.bank, players, rng.IntN(2), rng, time.Now(), seeded)
	if err != nil {
		_ = h.store.AbandonBattleMatch(ctx, matchID)
		h.mu.Lock()
		delete(h.inFlight, human.playerID)
		h.mu.Unlock()
		return
	}

	ar := &activeRoom{
		room:    room,
		players: [2]string{human.playerID, botPlayer.ID},
		entries: [2]*queueEntry{human, nil},
		bot:     &battle.BotController{BotIndex: 1},
	}
	h.mu.Lock()
	delete(h.inFlight, human.playerID)
	h.rooms[matchID] = ar
	h.playerRoom[human.playerID] = matchID
	now := time.Now()
	if h.clients[human.playerID] == nil {
		ar.disconnectedAt[0] = now
	}
	h.sendToLocked(human.playerID, "matched", map[string]any{
		"matchId":             matchID,
		"room":                room.Snapshot(0, now),
		"opponent":            opponentView(room, 0),
		"isBot":               true,
		"opponentStakeRarity": botPlayer.Stake.Rarity,
	})
	h.mu.Unlock()
}

func battlePlayer(cfg *engineclient.BattleConfig, entry *queueEntry) *battle.Player {
	p := &battle.Player{
		ID:             entry.playerID,
		Name:           entry.name,
		CharacterID:    entry.characterID,
		Stake:          entry.stake,
		LoadoutCardIDs: entry.loadoutCardIDs,
		LoadoutTags:    entry.loadoutTags,
	}
	if entry.characterID == "" {
		p.CharacterName = "全题库"
		p.Category = ""
		p.CategoryLabel = "全题库"
		return p
	}
	if character := characterByID(cfg, entry.characterID); character != nil {
		p.CharacterName = character.Name
		p.Category = character.Category
		p.CategoryLabel = character.CategoryLabel
	}
	return p
}

func storeCards(stake battle.Stake) []store.BattleStakeCard {
	out := make([]store.BattleStakeCard, 0, len(stake.Cards))
	for _, card := range stake.Cards {
		out = append(out, store.BattleStakeCard{CardDefID: card.CardDefID, Copies: card.Copies})
	}
	return out
}

func ruleSetFromConfig(cfg *engineclient.BattleConfig) battle.RuleSet {
	return battle.RuleSet{
		QuestionSeconds:    cfg.QuestionSeconds,
		QuestionsPerPlayer: cfg.QuestionsPerPlayer,
		MaxRounds:          cfg.MaxRounds,
		PreferredPercent:   cfg.PreferredPercent,
		Reveal:             time.Duration(cfg.RevealMS) * time.Millisecond,
		RoundBreak:         time.Duration(cfg.RoundBreakMS) * time.Millisecond,
		MatchStart:         time.Duration(cfg.MatchStartMS) * time.Millisecond,
		AugmentSeconds:     10,
	}
}

func opponentView(room *battle.Room, you int) map[string]any {
	other := 1 - you
	p := room.Players[other]
	return map[string]any{
		"playerId":      p.ID,
		"name":          p.Name,
		"characterId":   p.CharacterID,
		"characterName": p.CharacterName,
		"categoryLabel": p.CategoryLabel,
		"stake":         p.Stake,
	}
}

// CancelQueue removes a waiting player.
func (h *battleHub) CancelQueue(playerID string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.removeQueueEntryLocked(playerID)
	h.sendToLocked(playerID, "queue", map[string]any{"inQueue": false})
}

// Answer submits a choice for the active player.
func (h *battleHub) Answer(playerID, matchID, questionID string, round int, option int) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	ar := h.rooms[matchID]
	if ar == nil {
		return newBattleError(http.StatusNotFound, "battle_not_found", "对局不存在")
	}
	index := -1
	for i, id := range ar.players {
		if id == playerID {
			index = i
			break
		}
	}
	if index < 0 {
		return newBattleError(http.StatusForbidden, "battle_not_player", "你不在该对局中")
	}
	if ar.room.Round != round {
		return newBattleError(http.StatusConflict, "battle_wrong_round", "轮次已变化")
	}
	if err := ar.room.Answer(index, questionID, option, time.Now()); err != nil {
		// A late answer flips the room to reveal before returning an error;
		// broadcast that authoritative state so both clients leave the question.
		h.broadcastRoomLocked(ar)
		return newBattleError(http.StatusConflict, "battle_answer_rejected", err.Error())
	}
	h.broadcastRoomLocked(ar)
	return nil
}

// Forfeit ends a match from one player's perspective.
func (h *battleHub) Forfeit(playerID, matchID string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	ar := h.rooms[matchID]
	if ar == nil {
		return newBattleError(http.StatusNotFound, "battle_not_found", "对局不存在")
	}
	index := -1
	for i, id := range ar.players {
		if id == playerID {
			index = i
			break
		}
	}
	if index < 0 {
		return newBattleError(http.StatusForbidden, "battle_not_player", "你不在该对局中")
	}
	ar.room.Forfeit(index, time.Now())
	h.broadcastRoomLocked(ar)
	if ar.room.Finished && !ar.settled && !ar.settling {
		ar.settling = true
		go h.settleRoomAsync(ar)
	}
	return nil
}

func (h *battleHub) broadcastRoomLocked(ar *activeRoom) {
	now := time.Now()
	for i, playerID := range ar.players {
		client := h.clients[playerID]
		if client == nil {
			continue
		}
		h.sendJSONLocked(client, "state", map[string]any{"room": ar.room.Snapshot(i, now)})
	}
}

type battleRewardView struct {
	CardDefID string `json:"cardDefId"`
	Name      string `json:"name"`
	Rarity    string `json:"rarity"`
	ArtURL    string `json:"artUrl"`
	IsNew     bool   `json:"isNew"`
}

type battleResultView struct {
	MatchID       string               `json:"matchId"`
	Outcome       string               `json:"outcome"` // win | lose | draw | cancelled | abandoned
	WinnerID      string               `json:"winnerId,omitempty"`
	Scores        [2]int               `json:"scores"`
	Rounds        []battle.RoundResult `json:"rounds"`
	Rewards       []battleRewardView   `json:"rewards"`
	LostStake     []battle.StakeCard   `json:"lostStake"`
	RewardBoosted bool                 `json:"rewardBoosted,omitempty"`
}

// settleRoomAsync 调度一次结算：锁内取对局状态，锁外调引擎 HTTP，
// 再重新加锁落库与广播。引擎调用不持锁，不阻塞其他对局。
func (h *battleHub) settleRoomAsync(ar *activeRoom) {
	h.mu.Lock()
	if ar.settled || !ar.room.Finished {
		h.mu.Unlock()
		return
	}
	room := ar.room
	status, winnerIndex := "draw", -1
	if room.Winner != nil {
		winnerIndex = *room.Winner
		status = "settled"
	}
	if room.EndReason == "cancel" || room.EndReason == "question_error" {
		status = "cancelled"
	}
	gap := 0
	stakeRarity := ""
	winnerID := ""
	if winnerIndex >= 0 {
		scoreA := room.Players[0].Score
		scoreB := room.Players[1].Score
		gap = scoreA - scoreB
		if gap < 0 {
			gap = -gap
		}
		if gap == 0 {
			gap = 1
		}
		stakeRarity = room.Players[winnerIndex].Stake.Rarity
		winnerID = room.Players[winnerIndex].ID
	}
	h.mu.Unlock()

	// 锁外调引擎：AI 获胜不发卡；人类获胜检查圣杯对战加成并按分差概率表 roll 卡。
	var rule *engineclient.BattleReward
	rewardBoosted := false
	if winnerIndex >= 0 && !battle.IsBotPlayerID(winnerID) {
		srPlusBonus := 0.0
		if inv, err := h.store.GetInventory(context.Background(), winnerID); err == nil && inv["shengbei-battle-boost"] > 0 {
			srPlusBonus = 0.10
			rewardBoosted = true
		}
		if ar.room.Players[winnerIndex].DoubleStakeAugment && gap >= 20 {
			srPlusBonus += 0.05
		}
		normGap := (gap + 9) / 10
		if normGap < 1 {
			normGap = 1
		}
		if normGap > 10 {
			normGap = 10
		}
		seedHex, _ := newSeedHex()
		var err error
		rule, err = h.engine.BattleReward(stakeRarity, normGap, seedHex, srPlusBonus)
		if err != nil {
			rule = fallbackReward(h.config, stakeRarity, normGap, srPlusBonus)
		}
	}

	h.mu.Lock()
	defer h.mu.Unlock()
	h.settleRoomLocked(ar, time.Now(), status, winnerIndex, gap, rule, rewardBoosted)
}

func (h *battleHub) settleRoomLocked(ar *activeRoom, now time.Time, status string, winnerIndex, gap int, rule *engineclient.BattleReward, rewardBoosted bool) {
	if ar.settled {
		return
	}
	room := ar.room
	scoreA := room.Players[0].Score
	scoreB := room.Players[1].Score
	winnerID := room.WinnerID()
	var rewardCards []store.BattleRewardCard
	var rewardViews []battleRewardView
	if winnerIndex >= 0 && !battle.IsBotPlayerID(winnerID) {
		draws := 1
		if rule != nil && rule.Draws > 0 {
			draws = rule.Draws
		}
		var rarities []string
		if rule != nil && len(rule.Rarities) > 0 {
			rarities = rule.Rarities
		} else {
			r := "R"
			if rule != nil && rule.Rarity != "" {
				r = rule.Rarity
			}
			for i := 0; i < draws; i++ {
				rarities = append(rarities, r)
			}
		}
		owned, _ := h.store.OwnedCardDefs(context.Background(), winnerID)
		rewardCards = pickBattleRewardsList(rarities, h.rng)
		seenRewards := map[string]bool{}
		for _, card := range rewardCards {
			def := cardsByID[card.CardDefID]
			rewardViews = append(rewardViews, battleRewardView{
				CardDefID: card.CardDefID,
				Name:      def.Name,
				Rarity:    def.Rarity,
				ArtURL:    def.ArtURL,
				IsNew:     owned[card.CardDefID] == 0 && !seenRewards[card.CardDefID],
			})
			seenRewards[card.CardDefID] = true
		}
	}
	roundsJSON, _ := json.Marshal(room.RoundScores)
	result := store.BattleSettlement{
		MatchID:            room.ID,
		Status:             status,
		WinnerID:           winnerID,
		ScoreA:             scoreA,
		ScoreB:             scoreB,
		RoundsJSON:         string(roundsJSON),
		Rewards:            rewardCards,
		ConsumeBattleBoost: rewardBoosted,
	}
	ctx, cancel := context.WithTimeout(context.Background(), battleSettleTimeout)
	defer cancel()
	if err := h.store.SettleBattle(ctx, result); err != nil {
		slog.Error("settle battle", "match", room.ID, "err", err)
		ar.settleFails++
		// 复位调度标志：本次结算结束，下一轮 tick 会在锁外重新调用引擎重试。
		ar.settling = false
		if ar.settleFails >= battleSettleMaxFails {
			// 连续 3 次失败：强制放弃对局。AbandonBattleMatch 解锁 battle_stakes
			// 并把 DB playing 行置为 abandoned，赌注卡可再次使用；
			// 内存房间与 playerRoom 立即释放，双方收到 abandoned 结算。
			if abelErr := h.store.AbandonBattleMatch(context.Background(), room.ID); abelErr != nil {
				slog.Error("abandon battle after settle failures", "match", room.ID, "err", abelErr)
			}
			for i, playerID := range ar.players {
				view := battleResultView{
					MatchID:   room.ID,
					Outcome:   "abandoned",
					Scores:    [2]int{scoreA, scoreB},
					Rounds:    append([]battle.RoundResult{}, room.RoundScores...),
					Rewards:   []battleRewardView{},
					LostStake: []battle.StakeCard{},
				}
				ar.result[i] = view
				h.sendToLocked(playerID, "matchEnd", view)
			}
			for _, id := range ar.players {
				delete(h.playerRoom, id)
			}
			delete(h.rooms, room.ID)
			return
		}
		return
	}
	ar.settleFails = 0
	ar.settling = false
	ar.settled = true
	// 本局用过的题并入人类玩家历史：跨局优先抽该用户未用过的题。
	for _, pid := range ar.players {
		if battle.IsBotPlayerID(pid) {
			continue
		}
		if h.questionHistory[pid] == nil {
			h.questionHistory[pid] = map[string]bool{}
		}
		for id := range room.QuestionIDsUsed() {
			h.questionHistory[pid][id] = true
		}
	}
	ar.finishedAt = now
	base := battleResultView{
		MatchID:   room.ID,
		WinnerID:  room.WinnerID(),
		Scores:    [2]int{scoreA, scoreB},
		Rounds:    append([]battle.RoundResult{}, room.RoundScores...),
		Rewards:   []battleRewardView{},
		LostStake: []battle.StakeCard{},
	}
	if status != "cancelled" && status != "abandoned" {
		ar.rematch = newRematchState(ar, now, h.rng)
	}
	for i, playerID := range ar.players {
		if battle.IsBotPlayerID(playerID) {
			continue
		}
		view := base
		switch {
		case status == "cancelled":
			view.Outcome = "cancelled"
		case winnerIndex < 0:
			view.Outcome = "draw"
		case i == winnerIndex:
			view.Outcome = "win"
			view.Rewards = rewardViews
			view.RewardBoosted = rewardBoosted
		default:
			view.Outcome = "lose"
			view.LostStake = room.Players[i].Stake.Cards
		}
		ar.result[i] = view
		h.sendToLocked(playerID, "matchEnd", view)
		if ar.rematch != nil {
			h.sendToLocked(playerID, "rematch", h.rematchViewLocked(ar, i, now))
		}
	}
}

func fallbackReward(cfg *engineclient.BattleConfig, rarity string, gap int, srPlusBonus float64) *engineclient.BattleReward {
	draws := 1
	if cfg != nil {
		for _, rule := range cfg.StakeRules {
			if strings.EqualFold(rule.Rarity, rarity) {
				draws = rule.Draws
				break
			}
		}
	}
	// Fallback probability table aligned with fz-core/src/battle.rs
	type rw struct {
		r string
		w float64
	}
	var weights []rw
	switch {
	case gap <= 3:
		weights = []rw{{"N", 0.50}, {"R", 0.35}, {"SR", 0.13}, {"SSR", 0.015}, {"UR", 0.005}}
	case gap <= 6:
		weights = []rw{{"N", 0.35}, {"R", 0.38}, {"SR", 0.22}, {"SSR", 0.04}, {"UR", 0.01}}
	case gap <= 8:
		weights = []rw{{"N", 0.20}, {"R", 0.35}, {"SR", 0.33}, {"SSR", 0.09}, {"UR", 0.03}}
	default:
		weights = []rw{{"N", 0.10}, {"R", 0.25}, {"SR", 0.42}, {"SSR", 0.17}, {"UR", 0.06}}
	}
	if srPlusBonus > 0 {
		srPlusSum := 0.0
		lowSum := 0.0
		for _, it := range weights {
			if it.r == "SR" || it.r == "SSR" || it.r == "UR" {
				srPlusSum += it.w
			} else {
				lowSum += it.w
			}
		}
		if srPlusSum > 0 && lowSum > 0 {
			add := srPlusBonus
			if add > lowSum*0.95 {
				add = lowSum * 0.95
			}
			for i := range weights {
				if weights[i].r == "SR" || weights[i].r == "SSR" || weights[i].r == "UR" {
					weights[i].w += add * (weights[i].w / srPlusSum)
				} else {
					weights[i].w -= add * (weights[i].w / lowSum)
				}
			}
		}
	}
	rarities := make([]string, 0, draws)
	top := "N"
	rank := map[string]int{"N": 1, "R": 2, "SR": 3, "SSR": 4, "UR": 5}
	for i := 0; i < draws; i++ {
		roll := rand.Float64()
		acc := 0.0
		picked := "N"
		for _, it := range weights {
			acc += it.w
			if roll <= acc {
				picked = it.r
				break
			}
		}
		rarities = append(rarities, picked)
		if rank[picked] > rank[top] {
			top = picked
		}
	}
	return &engineclient.BattleReward{Rarity: top, Draws: draws, Rarities: rarities}
}

func pickBattleRewardsList(rarities []string, rng *rand.Rand) []store.BattleRewardCard {
	loadContent()
	byRarity := make(map[string][]CardDef)
	for _, def := range cardsByID {
		if def.Unlocked {
			byRarity[def.Rarity] = append(byRarity[def.Rarity], def)
		}
	}
	out := make([]store.BattleRewardCard, 0, len(rarities))
	for _, r := range rarities {
		pool := byRarity[r]
		if len(pool) == 0 {
			pool = byRarity["R"]
		}
		if len(pool) == 0 {
			continue
		}
		def := pool[rng.IntN(len(pool))]
		out = append(out, store.BattleRewardCard{CardDefID: def.ID, PoiID: def.PoiID, Rarity: def.Rarity})
	}
	return out
}

// Attach registers an SSE client. Only one connection per player is kept.
func (h *battleHub) Attach(playerID string) (*battleClient, func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if old := h.clients[playerID]; old != nil {
		old.close()
	}
	client := &battleClient{playerID: playerID, ch: make(chan []byte, 64)}
	h.clients[playerID] = client
	if matchID, ok := h.playerRoom[playerID]; ok {
		if ar := h.rooms[matchID]; ar != nil {
			for i, id := range ar.players {
				if id == playerID {
					ar.disconnectedAt[i] = time.Time{}
				}
			}
		}
	}
	return client, func() {
		h.mu.Lock()
		if h.clients[playerID] == client {
			delete(h.clients, playerID)
			// A player who drops while waiting should not stay in the queue.
			h.removeQueueEntryLocked(playerID)
			if matchID, ok := h.playerRoom[playerID]; ok {
				if ar := h.rooms[matchID]; ar != nil {
					if !ar.settled {
						for i, id := range ar.players {
							if id == playerID {
								ar.disconnectedAt[i] = time.Now()
							}
						}
					} else {
						h.handleRematchDisconnectLocked(ar, playerID, time.Now())
					}
				}
			}
		}
		client.close()
		h.mu.Unlock()
	}
}

// SnapshotFor returns the initial SSE frame for a player.
func (h *battleHub) SnapshotFor(playerID string) map[string]any {
	h.mu.Lock()
	defer h.mu.Unlock()
	if matchID, ok := h.playerRoom[playerID]; ok {
		if ar := h.rooms[matchID]; ar != nil {
			index := 0
			for i, id := range ar.players {
				if id == playerID {
					index = i
				}
			}
			if ar.settled {
				if ar.acked[index] {
					return map[string]any{"kind": "idle"}
				}
				now := time.Now()
				out := map[string]any{"kind": "room", "room": ar.room.Snapshot(index, now)}
				out["result"] = ar.result[index]
				if ar.rematch != nil {
					out["rematch"] = h.rematchViewLocked(ar, index, now)
				}
				return out
			}
			return map[string]any{"kind": "room", "room": ar.room.Snapshot(index, time.Now())}
		}
	}
	if item := h.findQueueEntryLocked(playerID); item != nil {
		return map[string]any{
			"kind": "queue",
			"queue": map[string]any{
				"inQueue":     true,
				"since":       item.joinedAt.UnixMilli(),
				"characterId": item.characterID,
				"stake":       item.stake,
			},
		}
	}
	return map[string]any{"kind": "idle"}
}

func (h *battleHub) sendToLocked(playerID, eventType string, data any) {
	client := h.clients[playerID]
	if client == nil {
		return
	}
	h.sendJSONLocked(client, eventType, data)
}

func (h *battleHub) sendJSONLocked(client *battleClient, eventType string, data any) {
	payload, err := json.Marshal(map[string]any{"type": eventType, "data": data})
	if err != nil {
		return
	}
	select {
	case client.ch <- payload:
	default:
		// Slow client: close channel to unblock writer so defer detach() runs cleanup.
		client.close()
	}
}

// battleStakeInput is the wire format for one wager line.
type battleStakeInput struct {
	CardDefID string `json:"cardDefId"`
	Copies    int    `json:"copies"`
}

// HTTP handlers -------------------------------------------------------------

func (h *Handler) battleConfig(w http.ResponseWriter, r *http.Request) {
	cfg, err := h.battleHub.Config(r.Context())
	if err != nil {
		writeBattleError(w, err)
		return
	}
	characters := make([]map[string]any, 0, len(cfg.Characters))
	for _, c := range cfg.Characters {
		characters = append(characters, map[string]any{
			"id": c.ID, "name": c.Name, "category": c.Category, "categoryLabel": c.CategoryLabel,
		})
	}
	stakeRules := make([]map[string]any, 0, len(cfg.StakeRules))
	for _, r := range cfg.StakeRules {
		stakeRules = append(stakeRules, map[string]any{
			"rarity": r.Rarity, "copies": r.Copies, "draws": r.Draws,
		})
	}
	gapTiers := make([]map[string]any, 0, len(cfg.GapTiers))
	for _, t := range cfg.GapTiers {
		gapTiers = append(gapTiers, map[string]any{
			"minGap": t.MinGap, "maxGap": t.MaxGap, "rarity": t.Rarity,
		})
	}
	unlockedCharacters := make([]string, 0)
	if p, ok := h.playerFromRequest(r); ok {
		if inv, err := h.store.GetInventory(r.Context(), p.ID); err == nil {
			for _, c := range cfg.Characters {
				if inv["partner-"+c.ID] > 0 {
					unlockedCharacters = append(unlockedCharacters, c.ID)
				}
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"configVersion":      cfg.ConfigVersion,
		"characters":         characters,
		"unlockedCharacters": unlockedCharacters,
		"stakeRules":         stakeRules,
		"gapTiers":           gapTiers,
		"questionSeconds":    cfg.QuestionSeconds,
		"questionsPerPlayer": cfg.QuestionsPerPlayer,
		"maxRounds":          cfg.MaxRounds,
		"preferredPercent":   cfg.PreferredPercent,
		"revealMs":           cfg.RevealMS,
		"roundBreakMs":       cfg.RoundBreakMS,
		"matchStartMs":       cfg.MatchStartMS,
	})
}

func (h *Handler) battleQueue(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var req struct {
		CharacterID    string             `json:"characterId"`
		Stake          []battleStakeInput `json:"stake"`
		LoadoutCardIDs []string           `json:"loadoutCardIds"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "请求格式不正确")
		return
	}
	cleanIDs, tags, err := h.resolveLoadoutTags(r.Context(), p.ID, req.LoadoutCardIDs)
	if err != nil {
		writeBattleError(w, err)
		return
	}
	if len(cleanIDs) > 0 {
		_ = h.store.SaveBattleLoadout(r.Context(), p.ID, cleanIDs)
	}
	if err := h.battleHub.JoinQueue(r.Context(), p.ID, req.CharacterID, req.Stake, cleanIDs, tags); err != nil {
		writeBattleError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) battleQueueDelete(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	h.battleHub.CancelQueue(p.ID)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) battleAnswer(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var req struct {
		MatchID    string `json:"matchId"`
		Round      int    `json:"round"`
		QuestionID string `json:"questionId"`
		Option     int    `json:"option"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "请求格式不正确")
		return
	}
	if err := h.battleHub.Answer(p.ID, req.MatchID, req.QuestionID, req.Round, req.Option); err != nil {
		writeBattleError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) battleForfeit(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var req struct {
		MatchID string `json:"matchId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "请求格式不正确")
		return
	}
	if err := h.battleHub.Forfeit(p.ID, req.MatchID); err != nil {
		writeBattleError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) battleEvents(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	if !battleOriginAllowed(r) {
		writeError(w, http.StatusForbidden, "forbidden", "来源校验失败")
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "stream_unavailable", "当前环境不支持事件流")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte("retry: 3000\n\n"))
	flusher.Flush()

	client, detach := h.battleHub.Attach(p.ID)
	defer detach()

	// Initial authoritative snapshot。Attach 之后再写快照，保证首帧顺序：
	// 事件帧只会排在快照之后到达客户端；快照 marshal 失败时兜底发空快照，不丢首帧。
	snapshotPayload, snapErr := json.Marshal(map[string]any{"type": "snapshot", "data": h.battleHub.SnapshotFor(p.ID)})
	if snapErr != nil {
		snapshotPayload = []byte(`{"type":"snapshot","data":{"kind":"idle"}}`)
	}
	if _, err := w.Write([]byte("data: " + string(snapshotPayload) + "\n\n")); err != nil {
		return
	}
	flusher.Flush()
	heartbeat := time.NewTicker(15 * time.Second)
	defer heartbeat.Stop()
	for {
		select {
		case payload, open := <-client.ch:
			if !open {
				return
			}
			if _, err := w.Write([]byte("data: " + string(payload) + "\n\n")); err != nil {
				return
			}
			flusher.Flush()
		case <-heartbeat.C:
			if _, err := w.Write([]byte(": ping\n\n")); err != nil {
				return
			}
			flusher.Flush()
		case <-r.Context().Done():
			return
		}
	}
}

func battleOriginAllowed(r *http.Request) bool {
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true // non-browser clients / tests
	}
	host := r.Host
	if i := strings.Index(host, ":"); i >= 0 {
		host = host[:i]
	}
	originHost := origin
	if i := strings.Index(originHost, "://"); i >= 0 {
		originHost = originHost[i+3:]
	}
	if i := strings.Index(originHost, "/"); i >= 0 {
		originHost = originHost[:i]
	}
	if i := strings.Index(originHost, ":"); i >= 0 {
		originHost = originHost[:i]
	}
	return originHost == host || originHost == "localhost" || originHost == "127.0.0.1"
}

func writeBattleError(w http.ResponseWriter, err error) {
	var battleErr *battleAPIError
	if errors.As(err, &battleErr) {
		writeError(w, battleErr.status, battleErr.code, battleErr.message)
		return
	}
	// 内部错误原文只进服务端日志，不回传客户端（防信息泄漏）。
	slog.Error("battle request failed", "err", err)
	writeError(w, http.StatusInternalServerError, "battle_failed", "对战服务暂时不可用")
}
