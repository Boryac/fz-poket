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
	playerID    string
	name        string
	characterID string
	stake       battle.Stake
	joinedAt    time.Time
}

type activeRoom struct {
	room       *battle.Room
	players    [2]string
	settled    bool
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

	config   *engineclient.BattleConfig
	configAt time.Time

	clients    map[string]*battleClient
	queue      []*queueEntry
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
		clients:         map[string]*battleClient{},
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
	defer h.mu.Unlock()
	for _, ar := range h.rooms {
		if ar.settled {
			if !ar.finishedAt.IsZero() && now.Sub(ar.finishedAt) > 10*time.Minute {
				delete(h.rooms, ar.room.ID)
				for _, id := range ar.players {
					delete(h.playerRoom, id)
				}
			}
			continue
		}
		if !ar.room.Finished {
			for i := range ar.players {
				if !ar.disconnectedAt[i].IsZero() && now.Sub(ar.disconnectedAt[i]) > battleDisconnectGrace {
					ar.room.Forfeit(i, now)
					ar.disconnectedAt[i] = time.Time{}
					h.broadcastRoomLocked(ar)
					break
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

// JoinQueue validates the player's wager and either pairs with a random
// waiting player or joins the single queue.
func (h *battleHub) JoinQueue(ctx context.Context, playerID, characterID string, input []battleStakeInput) error {
	cfg, err := h.Config(ctx)
	if err != nil {
		return err
	}
	character := characterByID(cfg, characterID)
	if character == nil {
		return newBattleError(http.StatusBadRequest, "battle_invalid_character", "角色不存在")
	}
	stake, err := resolveStake(input, cfg)
	if err != nil {
		return err
	}
	owned, err := h.store.OwnedCardDefs(ctx, playerID)
	if err != nil {
		return err
	}
	for _, card := range stake.Cards {
		if owned[card.CardDefID] < card.Copies {
			return newBattleError(http.StatusConflict, "battle_not_enough_cards", "赌注卡牌数量不足")
		}
	}
	name := playerID
	if account, err := h.store.AccountByPlayer(ctx, playerID); err == nil && account.Username != "" {
		name = account.Username
	}

	h.mu.Lock()
	if h.clients[playerID] == nil {
		h.mu.Unlock()
		return newBattleError(http.StatusConflict, "battle_not_connected", "请先连接对战服务")
	}
	if matchID, inRoom := h.playerRoom[playerID]; inRoom {
		ar := h.rooms[matchID]
		if ar != nil && !ar.settled && !ar.room.Finished {
			h.mu.Unlock()
			return newBattleError(http.StatusConflict, "battle_already_in_match", "你已在对局中")
		}
		// Finished rooms are kept briefly for the result screen; a new queue
		// request releases the old mapping.
		delete(h.playerRoom, playerID)
	}
	for _, item := range h.queue {
		if item.playerID == playerID {
			h.mu.Unlock()
			return newBattleError(http.StatusConflict, "battle_already_in_queue", "你已在匹配队列中")
		}
	}
	entry := &queueEntry{playerID: playerID, name: name, characterID: character.ID, stake: stake, joinedAt: time.Now()}
	var opponent *queueEntry
	if len(h.queue) > 0 {
		// 随机匹配：从队列中随机取一名等待者，不按入队先后（FIFO）。
		idx := h.rng.IntN(len(h.queue))
		opponent = h.queue[idx]
		h.queue = append(h.queue[:idx], h.queue[idx+1:]...)
	} else {
		h.queue = append(h.queue, entry)
		h.sendToLocked(playerID, "queue", map[string]any{
			"inQueue":     true,
			"since":       entry.joinedAt.UnixMilli(),
			"characterId": character.ID,
			"stake":       stake,
		})
		h.mu.Unlock()
		// 入队即留痕：剧情 battle_queued 步骤的服务端核验依据；日志失败不阻断匹配。
		_ = h.store.LogBattleQueueJoin(ctx, playerID)
		return nil
	}
	h.mu.Unlock()
	// 已配对同样视为入队成功，留痕同上。
	_ = h.store.LogBattleQueueJoin(ctx, playerID)

	// Engine and store work stays outside the hub lock.
	if err := h.startMatch(ctx, cfg, opponent, entry); err != nil {
		h.mu.Lock()
		// Put the innocent waiting player back at the front if possible.
		if opponent != nil {
			h.queue = append([]*queueEntry{opponent}, h.queue...)
			h.sendToLocked(opponent.playerID, "error", map[string]any{"code": "battle_match_failed", "message": "匹配失败，请重试"})
		}
		h.sendToLocked(entry.playerID, "error", map[string]any{"code": "battle_match_failed", "message": err.Error()})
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
	if err := h.store.CreateBattleMatch(ctx, m); err != nil {
		return err
	}
	if err := h.store.ReserveBattleStakes(ctx, matchID, a.playerID, m.StakeA); err != nil {
		_ = h.store.AbandonBattleMatch(ctx, matchID)
		return fmt.Errorf("锁定 %s 的赌注失败", a.name)
	}
	if err := h.store.ReserveBattleStakes(ctx, matchID, b.playerID, m.StakeB); err != nil {
		_ = h.store.AbandonBattleMatch(ctx, matchID)
		return fmt.Errorf("锁定 %s 的赌注失败", b.name)
	}
	players := [2]*battle.Player{
		battlePlayer(cfg, a),
		battlePlayer(cfg, b),
	}
	rng := rand.New(rand.NewPCG(uint64(time.Now().UnixNano()), uint64(time.Now().UnixNano()>>1)))
	// 用双方历史题集合作为本局种子：跨局优先抽该用户未用过的题。
	seeded := map[string]bool{}
	for _, pid := range []string{a.playerID, b.playerID} {
		for id := range h.questionHistory[pid] {
			seeded[id] = true
		}
	}
	room, err := battle.NewRoom(matchID, ruleSetFromConfig(cfg), h.bank, players, rng.IntN(2), rng, time.Now(), seeded)
	if err != nil {
		_ = h.store.AbandonBattleMatch(ctx, matchID)
		return err
	}
	ar := &activeRoom{room: room, players: [2]string{a.playerID, b.playerID}}
	h.mu.Lock()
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
	h.sendToLocked(a.playerID, "matched", map[string]any{"matchId": matchID, "room": room.Snapshot(0, now), "opponent": opponentView(room, 0)})
	h.sendToLocked(b.playerID, "matched", map[string]any{"matchId": matchID, "room": room.Snapshot(1, now), "opponent": opponentView(room, 1)})
	h.mu.Unlock()
	return nil
}

func battlePlayer(cfg *engineclient.BattleConfig, entry *queueEntry) *battle.Player {
	character := characterByID(cfg, entry.characterID)
	p := &battle.Player{
		ID:          entry.playerID,
		Name:        entry.name,
		CharacterID: entry.characterID,
		Stake:       entry.stake,
	}
	if character != nil {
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
	next := h.queue[:0]
	for _, item := range h.queue {
		if item.playerID != playerID {
			next = append(next, item)
		}
	}
	h.queue = next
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
	MatchID   string               `json:"matchId"`
	Outcome   string               `json:"outcome"` // win | lose | draw | cancelled | abandoned
	WinnerID  string               `json:"winnerId,omitempty"`
	Scores    [2]int               `json:"scores"`
	Rounds    []battle.RoundResult `json:"rounds"`
	Rewards   []battleRewardView   `json:"rewards"`
	LostStake []battle.StakeCard   `json:"lostStake"`
}

// settleRoomAsync 调度一次结算：锁内取对局状态，锁外调引擎 HTTP，
// 再锁内落库与广播。引擎调用不持锁，不阻塞其他对局。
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
	}
	h.mu.Unlock()

	// 锁外调引擎：引擎不可用时用缓存规则表兜底，不阻塞锁内的其他对局。
	var rule *engineclient.BattleReward
	if winnerIndex >= 0 {
		var err error
		rule, err = h.engine.BattleReward(stakeRarity, gap)
		if err != nil {
			rule = fallbackReward(h.config, stakeRarity, gap)
		}
	}
	h.settleRoomLocked(ar, time.Now(), status, winnerIndex, gap, rule)
}

func (h *battleHub) settleRoomLocked(ar *activeRoom, now time.Time, status string, winnerIndex, gap int, rule *engineclient.BattleReward) {
	if ar.settled {
		return
	}
	room := ar.room
	scoreA := room.Players[0].Score
	scoreB := room.Players[1].Score
	var rewardCards []store.BattleRewardCard
	var rewardViews []battleRewardView
	if winnerIndex >= 0 {
		draws := 1
		if rule != nil {
			draws = rule.Draws
		}
		if rule == nil || rule.Rarity == "" {
			rule = &engineclient.BattleReward{Rarity: "R", Draws: draws}
		}
		owned, _ := h.store.OwnedCardDefs(context.Background(), room.Players[winnerIndex].ID)
		rewardCards = pickBattleRewards(rule.Rarity, draws)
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
		MatchID:    room.ID,
		Status:     status,
		WinnerID:   room.WinnerID(),
		ScoreA:     scoreA,
		ScoreB:     scoreB,
		RoundsJSON: string(roundsJSON),
		Rewards:    rewardCards,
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
	// 本局用过的题并入双方历史：跨局优先抽该用户未用过的题。
	for _, pid := range ar.players {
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
	for i, playerID := range ar.players {
		view := base
		switch {
		case status == "cancelled":
			view.Outcome = "cancelled"
		case winnerIndex < 0:
			view.Outcome = "draw"
		case i == winnerIndex:
			view.Outcome = "win"
			view.Rewards = rewardViews
		default:
			view.Outcome = "lose"
			view.LostStake = room.Players[i].Stake.Cards
		}
		ar.result[i] = view
		h.sendToLocked(playerID, "matchEnd", view)
	}
}

func fallbackReward(cfg *engineclient.BattleConfig, rarity string, gap int) *engineclient.BattleReward {
	if cfg == nil {
		return nil
	}
	var tierRarity string
	for _, tier := range cfg.GapTiers {
		if gap >= tier.MinGap && gap <= tier.MaxGap {
			tierRarity = tier.Rarity
			break
		}
	}
	if tierRarity == "" {
		tierRarity = "UR"
	}
	draws := 1
	for _, rule := range cfg.StakeRules {
		if strings.EqualFold(rule.Rarity, rarity) {
			draws = rule.Draws
			break
		}
	}
	return &engineclient.BattleReward{Rarity: tierRarity, Draws: draws}
}

func pickBattleRewards(rarity string, count int) []store.BattleRewardCard {
	loadContent()
	pool := make([]CardDef, 0)
	for _, def := range cardsByID {
		if def.Unlocked && def.Rarity == rarity {
			pool = append(pool, def)
		}
	}
	if len(pool) == 0 {
		for _, def := range cardsByID {
			if def.Unlocked && def.Rarity == "R" {
				pool = append(pool, def)
			}
		}
	}
	out := make([]store.BattleRewardCard, 0, count)
	for i := 0; i < count && len(pool) > 0; i++ {
		def := pool[rand.IntN(len(pool))]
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
			if len(h.queue) > 0 {
				next := h.queue[:0]
				for _, item := range h.queue {
					if item.playerID != playerID {
						next = append(next, item)
					}
				}
				h.queue = next
			}
			if matchID, ok := h.playerRoom[playerID]; ok {
				if ar := h.rooms[matchID]; ar != nil && !ar.settled {
					for i, id := range ar.players {
						if id == playerID {
							ar.disconnectedAt[i] = time.Now()
						}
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
			out := map[string]any{"kind": "room", "room": ar.room.Snapshot(index, time.Now())}
			if ar.settled {
				out["result"] = ar.result[index]
			}
			return out
		}
	}
	for _, item := range h.queue {
		if item.playerID == playerID {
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
		// Slow client: drop the connection rather than block the room.
		client.close()
		delete(h.clients, client.playerID)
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
	writeJSON(w, http.StatusOK, map[string]any{
		"configVersion":      cfg.ConfigVersion,
		"characters":         characters,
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
		CharacterID string             `json:"characterId"`
		Stake       []battleStakeInput `json:"stake"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "请求格式不正确")
		return
	}
	if err := h.battleHub.JoinQueue(r.Context(), p.ID, req.CharacterID, req.Stake); err != nil {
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
	_, _ = w.Write([]byte("data: " + string(snapshotPayload) + "\n\n"))
	flusher.Flush()
	heartbeat := time.NewTicker(15 * time.Second)
	defer heartbeat.Stop()
	for {
		select {
		case payload, open := <-client.ch:
			if !open {
				return
			}
			_, _ = w.Write([]byte("data: " + string(payload) + "\n\n"))
			flusher.Flush()
		case <-heartbeat.C:
			_, _ = w.Write([]byte(": ping\n\n"))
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
