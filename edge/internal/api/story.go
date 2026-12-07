package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"hash/fnv"
	"net/http"
	"sort"
	"time"

	"fzd/internal/auth"
	"fzd/internal/store"
)

// storyProgressView 是剧情进度的对外形状：bootstrap 的 story 字段与
// PUT /api/v1/story/progress 的响应共用。
type storyProgressView struct {
	ActID    string   `json:"actId"`
	MaxActID string   `json:"maxActId,omitempty"`
	Beat     int      `json:"beat"`
	Skipped  bool     `json:"skipped"`
	Steps    []string `json:"steps"`
	Unlocks  []string `json:"unlocks"`
}

// GET /api/v1/story —— 公开，返回归一化后的剧本全文。
func (h *Handler) storyIndex(w http.ResponseWriter, r *http.Request) {
	loadContent()
	w.Header().Set("Cache-Control", "public, max-age=300")
	writeJSON(w, http.StatusOK, StoryContent())
}

// storyUnlocksFor 汇总截至当前幕的累计解锁；跳过则全开，从未进入则按第一幕解锁
// （否则新账号在自动入场前会只有地图可用）。
func storyUnlocksFor(actID string, skipped bool) []string {
	acts := StoryActSeq()
	seen := map[string]bool{}
	out := []string{}
	add := func(keys []string) {
		for _, key := range keys {
			if !seen[key] {
				seen[key] = true
				out = append(out, key)
			}
		}
	}
	if skipped {
		for _, act := range acts {
			add(act.Unlocks)
		}
		return out
	}
	if actID == "" {
		if len(acts) > 0 {
			add(acts[0].Unlocks)
		}
		return out
	}
	for _, act := range acts {
		if act.ID == actID {
			add(act.Unlocks)
			break
		}
		add(act.Unlocks)
	}
	return out
}

// storyView 组装剧情进度（含解锁集合），供 bootstrap 与进度接口复用。
func (h *Handler) storyView(ctx context.Context, playerID string) (storyProgressView, error) {
	loadContent()
	st, err := h.store.StoryState(ctx, playerID)
	if errors.Is(err, store.ErrNotFound) {
		return storyProgressView{
			ActID: "", Beat: 0, Skipped: false, Steps: []string{},
			Unlocks: storyUnlocksFor("", false),
		}, nil
	}
	if err != nil {
		return storyProgressView{}, err
	}
	steps, err := h.store.StoryCompletedSteps(ctx, playerID)
	if err != nil {
		return storyProgressView{}, err
	}
	return storyProgressView{
		ActID:    st.ActID,
		MaxActID: st.MaxActID,
		Beat:     st.Beat,
		Skipped:  st.Skipped,
		Steps:    steps,
		Unlocks:  storyUnlocksFor(st.MaxActID, st.Skipped),
	}, nil
}

// PUT /api/v1/story/progress —— 记录阅读位置；首次进入某幕时发放该幕入场奖励。
func (h *Handler) storyPutProgress(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var body struct {
		ActID string `json:"actId"`
		Beat  int    `json:"beat"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	loadContent()
	act, ok := StoryActByID(body.ActID)
	if !ok {
		// 空幕或不存在：不动位置，直接回当前进度。
		view, err := h.storyView(r.Context(), p.ID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "story_failed", err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"story": view, "granted": []string{}})
		return
	}
	if body.Beat < 0 || body.Beat >= len(act.Beats) {
		writeError(w, http.StatusBadRequest, "bad_beat", "句号超出范围")
		return
	}

	prev, err := h.store.StoryState(r.Context(), p.ID)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusInternalServerError, "story_failed", err.Error())
		return
	}
	granted := []string{}
	// 首次进入该幕：在同一事务里发入场奖励（幂等标记 + 发放）。
	if prev.ActID != act.ID {
		granted, err = h.grantActEntry(r.Context(), p.ID, act)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "story_reward_failed", err.Error())
			return
		}
	}
	if err := h.store.StoryPutPointer(r.Context(), p.ID, act.ID, body.Beat); err != nil {
		writeError(w, http.StatusInternalServerError, "story_failed", err.Error())
		return
	}
	view, err := h.storyView(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "story_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"story": view, "granted": granted})
}

// grantActEntry 发放一幕的入场奖励，返回已发放条目描述。
func (h *Handler) grantActEntry(ctx context.Context, playerID string, act *StoryAct) ([]string, error) {
	if len(act.EntryRewards) == 0 {
		return []string{}, nil
	}
	granted := []string{}
	tx, err := h.store.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	for i := range act.EntryRewards {
		reward := act.EntryRewards[i]
		inserted, err := h.store.StoryGrantTx(ctx, tx, playerID, reward.ID)
		if err != nil {
			return nil, err
		}
		if !inserted {
			continue
		}
		desc, err := h.grantStoryReward(ctx, tx, playerID, &reward)
		if err != nil {
			return nil, err
		}
		if desc != "" {
			granted = append(granted, desc)
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	sort.Strings(granted)
	return granted, nil
}

// grantActCompletionTx 在一幕的全部必做步骤完成后发放该幕的通关奖励（每幕三个卡包）。
// 幂等：每个奖励 id 独立写 story_grants，重复触发或重入本幕都不会重复发放。
func (h *Handler) grantActCompletionTx(ctx context.Context, tx *sql.Tx, playerID string, act *StoryAct) ([]string, error) {
	if act == nil || len(act.CompletionRewards) == 0 {
		return nil, nil
	}
	required := make([]string, 0, len(act.Steps))
	for _, step := range act.Steps {
		if !step.Optional {
			required = append(required, step.ID)
		}
	}
	if len(required) == 0 {
		return nil, nil
	}
	done, err := h.store.StoryAllStepsDoneTx(ctx, tx, playerID, required)
	if err != nil || !done {
		return nil, err
	}
	granted := []string{}
	for i := range act.CompletionRewards {
		reward := act.CompletionRewards[i]
		inserted, err := h.store.StoryGrantTx(ctx, tx, playerID, reward.ID)
		if err != nil {
			return nil, err
		}
		if !inserted {
			continue
		}
		desc, err := h.grantStoryReward(ctx, tx, playerID, &reward)
		if err != nil {
			return nil, err
		}
		if desc != "" {
			granted = append(granted, desc)
		}
	}
	return granted, nil
}

// POST /api/v1/story/steps/{id}/complete —— 服务端核验后幂等完成一步并发放该步奖励。
func (h *Handler) storyCompleteStep(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	stepID := r.PathValue("id")
	loadContent()
	step, ok := StoryStepByID(stepID)
	if !ok {
		writeError(w, http.StatusNotFound, "unknown_step", "剧情步骤不存在")
		return
	}
	st, err := h.store.StoryState(r.Context(), p.ID)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusConflict, "story_not_started", "还没有进入剧情")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "story_failed", err.Error())
		return
	}
	if st.Skipped {
		writeError(w, http.StatusConflict, "story_skipped", "已跳过剧情")
		return
	}
	// 该步所属幕必须已进入，避免跳过前面幕直接领取奖励。
	actID, ok := StoryStepAct(stepID)
	if !ok || actID != st.ActID {
		writeError(w, http.StatusConflict, "story_not_reached", "还没有进入这一幕")
		return
	}
	passed, err := h.storyVerify(r.Context(), p.ID, step)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "story_verify_failed", err.Error())
		return
	}
	if !passed {
		writeError(w, http.StatusConflict, "story_blocked", "先完成上一步")
		return
	}

	granted := []string{}
	inserted, err := h.store.StoryCompleteStep(r.Context(), p.ID, stepID, func(tx *sql.Tx) error {
		if step.Reward != nil {
			desc, err := h.grantStoryReward(r.Context(), tx, p.ID, step.Reward)
			if err != nil {
				return err
			}
			if desc != "" {
				granted = append(granted, desc)
			}
		}
		// 幕通关奖励：本步完成后重新检查每一幕的必做步骤，达成即发。
		// 遍历全部幕而不是只看当前幕，让升级前已完成旧幕的玩家在下次完成步骤时
		// 自然补领；story_grants 按奖励 id 幂等，重复触发不会重复发。
		for _, act := range StoryActSeq() {
			descs, err := h.grantActCompletionTx(r.Context(), tx, p.ID, act)
			if err != nil {
				return err
			}
			granted = append(granted, descs...)
		}
		return nil
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "story_reward_failed", err.Error())
		return
	}
	view, err := h.storyView(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "story_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"completed": inserted,
		"already":   !inserted,
		"granted":   granted,
		"story":     view,
	})
}

// POST /api/v1/story/skip —— 标记跳过剧情（不再强制入场，不补发奖励）。
func (h *Handler) storySkip(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	if err := h.store.StorySkip(r.Context(), p.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "story_failed", err.Error())
		return
	}
	view, err := h.storyView(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "story_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"story": view})
}

// ---------------- 服务端核验（白名单） ----------------

func (h *Handler) storyCount(ctx context.Context, query string, args ...any) (int, error) {
	var n int
	err := h.store.DB.QueryRowContext(ctx, query, args...).Scan(&n)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	return n, nil
}

// storyVerify 按 step.verify 白名单核验真实进度；attested 表示客户端自证（不带经济奖励）。
func (h *Handler) storyVerify(ctx context.Context, playerID string, step *StoryStep) (bool, error) {
	switch step.Verify {
	case "", "attested":
		return true, nil
	case "pack_opened":
		n, err := h.storyCount(ctx, `SELECT COUNT(1) FROM packs WHERE player_id = ? AND opened_at IS NOT NULL`, playerID)
		return n > 0, err
	case "pack_settled":
		n, err := h.storyCount(ctx, `SELECT COUNT(1) FROM user_cards WHERE player_id = ? AND settled = 1`, playerID)
		return n > 0, err
	case "cards_owned_min":
		min := 1
		if step.VerifyParam != nil && step.VerifyParam.MinCards > 0 {
			min = step.VerifyParam.MinCards
		}
		n, err := h.storyCount(ctx, `SELECT COUNT(DISTINCT card_def_id) FROM user_cards WHERE player_id = ?`, playerID)
		return n >= min, err
	case "duplicate_min":
		min := 1
		if step.VerifyParam != nil && step.VerifyParam.MinDuplicates > 0 {
			min = step.VerifyParam.MinDuplicates
		}
		if step.VerifyParam != nil && step.VerifyParam.CardID != "" {
			n, err := h.storyCount(ctx, `SELECT COUNT(1) FROM user_cards WHERE player_id = ? AND card_def_id = ?`, playerID, step.VerifyParam.CardID)
			return n >= min, err
		}
		n, err := h.storyCount(ctx,
			`SELECT COUNT(1) FROM (SELECT card_def_id FROM user_cards WHERE player_id = ? GROUP BY card_def_id HAVING COUNT(1) >= ?)`,
			playerID, min)
		return n > 0, err
	case "decompose_any":
		n, err := h.storyCount(ctx, `SELECT COUNT(1) FROM card_decompose_log WHERE player_id = ?`, playerID)
		return n > 0, err
	case "exchange_any":
		n, err := h.storyCount(ctx, `SELECT COUNT(1) FROM economy_ledger WHERE player_id = ? AND source = 'exchange_pack'`, playerID)
		return n > 0, err
	case "shop_purchase_any":
		n, err := h.storyCount(ctx, `SELECT COUNT(1) FROM economy_ledger WHERE player_id = ? AND source = 'shop'`, playerID)
		return n > 0, err
	case "checkin_success":
		n, err := h.storyCount(ctx, `SELECT COUNT(1) FROM checkins WHERE player_id = ? AND result = 'success'`, playerID)
		return n > 0, err
	case "battle_queued":
		// 入队即算：对战是纯 PVP 匹配，完成对局依赖对手，入队才是确定性可达成的进度。
		ok, err := h.store.HasBattleQueued(ctx, playerID)
		return ok, err
	case "cz_trip":
		snap, err := h.store.CZSnapshot(ctx, playerID)
		if errors.Is(err, store.ErrNoCZSave) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		return snap != nil && snap.Trips >= 1, nil
	default:
		return false, fmt.Errorf("unknown verify: %s", step.Verify)
	}
}

// ---------------- 奖励发放 ----------------

// grantStoryReward 在事务内发放一个奖励，返回人类可读的发放描述。
// 幂等由调用方（story_grants / story_steps 插入）保证，这里只负责落库。
func (h *Handler) grantStoryReward(ctx context.Context, tx *sql.Tx, playerID string, reward *StoryReward) (string, error) {
	if reward.Pack != nil {
		if err := h.grantStoryPack(ctx, tx, playerID, reward); err != nil {
			return "", err
		}
		return "pack:" + reward.ID, nil
	}
	if reward.Dust > 0 {
		if err := h.grantStoryDust(ctx, tx, playerID, reward); err != nil {
			return "", err
		}
		return fmt.Sprintf("dust:%d", reward.Dust), nil
	}
	if reward.Fragments > 0 {
		if err := h.grantStoryFragments(ctx, tx, playerID, reward); err != nil {
			return "", err
		}
		return fmt.Sprintf("fragments:%d", reward.Fragments), nil
	}
	if len(reward.Cards) > 0 {
		if err := h.grantStoryCards(ctx, tx, playerID, reward); err != nil {
			return "", err
		}
		return fmt.Sprintf("cards:%d", len(reward.Cards)), nil
	}
	return "", nil
}

func (h *Handler) grantStoryDust(ctx context.Context, tx *sql.Tx, playerID string, reward *StoryReward) error {
	poiID := "poi-sanfang"
	if reward.Pack != nil && reward.Pack.PoiID != "" {
		poiID = reward.Pack.PoiID
	}
	if err := h.store.AddDust(ctx, tx, playerID, poiID, reward.Dust); err != nil {
		return err
	}
	_, err := h.store.AppendLedgerTx(ctx, tx, playerID, store.CurrencyDust, reward.Dust,
		"story", "reward", reward.ID, "story:"+playerID+":"+reward.ID+":dust")
	return err
}

func (h *Handler) grantStoryFragments(ctx context.Context, tx *sql.Tx, playerID string, reward *StoryReward) error {
	if err := h.store.AddFragmentsTx(ctx, tx, playerID, reward.Fragments); err != nil {
		return err
	}
	_, err := h.store.AppendLedgerTx(ctx, tx, playerID, store.CurrencyFragment, reward.Fragments,
		"story", "reward", reward.ID, "story:"+playerID+":"+reward.ID+":fragments")
	return err
}

// grantStoryPack 发一个剧情卡包：卡 id 写死（不调引擎），不足一包的卡位按开包规则补齐。
func (h *Handler) grantStoryPack(ctx context.Context, tx *sql.Tx, playerID string, reward *StoryReward) error {
	packReward := reward.Pack
	if packReward == nil {
		return errors.New("story reward missing pack")
	}
	cards := storyPackCards(packReward.PackType, packReward.Cards, reward.ID)
	if len(cards) == 0 {
		return errors.New("story pack has no cards")
	}
	packID, err := store.NewPackID()
	if err != nil {
		return err
	}
	pack := &store.Pack{
		ID:             "pack-" + packID,
		PlayerID:       playerID,
		PackType:       packReward.PackType,
		PoiID:          packReward.PoiID,
		Seed:           "story-" + reward.ID,
		CardIDs:        cards,
		IdempotencyKey: "story:" + playerID + ":" + reward.ID,
	}
	_, err = h.store.CreatePackTx(ctx, tx, pack)
	return err
}

// grantStoryCards 直接发卡（如第四幕的 5 张同款 R）：一行一张，pack_id 为空、已入库。
func (h *Handler) grantStoryCards(ctx context.Context, tx *sql.Tx, playerID string, reward *StoryReward) error {
	for _, cardID := range reward.Cards {
		def, ok := cardsByID[cardID]
		if !ok {
			return fmt.Errorf("unknown card: %s", cardID)
		}
		id, err := auth.NewPlayerID()
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx,
			`INSERT INTO user_cards (id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled)
			 VALUES (?, ?, NULL, ?, ?, ?, 'task', 0, 1)`,
			"uc-"+id, playerID, cardID, def.PoiID, timeNowUnix())
		if err != nil {
			return fmt.Errorf("insert story card: %w", err)
		}
	}
	return nil
}

// storyPackRarities 是剧情包补齐卡位时的稀有度分布。剧情包不走概率抽卡，
// 固定给一档均匀的分布，避免整包全是 N；显式卡位仍然优先。
var storyPackRarities = map[string][]string{
	"S": {"N", "R", "R", "SR"},
	"A": {"N", "R", "SR"},
	"B": {"N", "R"},
}

// storyPackCards 返回剧情包的卡 id：显式卡位在前，不足一包的卡位按稀有度分布补齐。
// seed 用奖励 id 决定卡池轮转起点：同一幕的三个通关包内容不同，且同一奖励可复现。
func storyPackCards(packType string, explicit []string, seed string) []string {
	loadContent()
	pattern := storyPackRarities[packType]
	target := 4
	if len(pattern) > 0 {
		target = len(pattern)
	}
	seen := map[string]bool{}
	out := []string{}
	for _, id := range explicit {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	if len(out) >= target {
		return out
	}
	pools := packCardPools[packType]
	for slot := len(out); slot < target; slot++ {
		id := ""
		if len(pattern) > slot {
			id = storyPickCard(pools, pattern[slot], seed, seen)
		}
		// 目标稀有度池取尽时，按标准稀有度顺序兜底。
		for k := 0; id == "" && k < len(packRarityOrder); k++ {
			id = storyPickCard(pools, packRarityOrder[k], seed, seen)
		}
		if id == "" {
			break
		}
		seen[id] = true
		out = append(out, id)
	}
	// 池子不够时退到任意未使用的已解锁卡。
	if len(out) < target {
		var ids []string
		for id := range cardsByID {
			if !seen[id] && cardsByID[id].Unlocked {
				ids = append(ids, id)
			}
		}
		sort.Strings(ids)
		for _, id := range ids {
			if len(out) >= target {
				break
			}
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

// storyPackOffset 由 seed 算出卡池轮转起点（FNV-1a），保证确定性。
func storyPackOffset(seed string) int {
	h := fnv.New32a()
	_, _ = h.Write([]byte(seed))
	return int(h.Sum32() % 1_000_003)
}

// storyPickCard 从指定稀有度池里取第一张未使用的卡。起点由 seed+稀有度算出，
// 同一包内不同稀有度互不相关，同一奖励可复现。
func storyPickCard(pools map[string][]string, rarity, seed string, used map[string]bool) string {
	ids := pools[rarity]
	if len(ids) == 0 {
		return ""
	}
	offset := storyPackOffset(seed + ":" + rarity)
	for k := 0; k < len(ids); k++ {
		id := ids[(offset+k)%len(ids)]
		if !used[id] {
			return id
		}
	}
	return ""
}

// timeNowUnix 供发卡时间戳使用。
func timeNowUnix() int64 {
	return time.Now().Unix()
}
