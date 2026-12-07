package api

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	mrand "math/rand"
	"net/http"
	"os"
	"sort"
	"strconv"
	"time"

	"fzd/internal/engineclient"
	"fzd/internal/store"
)

// stayRange returns the production random pack window. Tests may shorten it
// with FZ_STAY_MIN_SEC/FZ_STAY_MAX_SEC so the full GPS flow runs in seconds.
func stayRange() (int, int) {
	minSec, maxSec := 900, 2400
	if raw := os.Getenv("FZ_STAY_MIN_SEC"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			minSec = n
		}
	}
	if raw := os.Getenv("FZ_STAY_MAX_SEC"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			maxSec = n
		}
	}
	if maxSec < minSec {
		maxSec = minSec
	}
	return minSec, maxSec
}

// requiredStaySec derives a stable random stay target for one check-in.
// The value is deterministic so completeCheckin can recompute it without
// persisting extra state, while each check-in gets its own duration.
func requiredStaySec(checkinID, poiID, level string) int {
	_ = level // levels share the same 15-40 minute in-fence window
	minSec, maxSec := stayRange()
	sum := sha256.Sum256([]byte(checkinID + ":" + poiID))
	n := int(binary.BigEndian.Uint16(sum[:2]))
	return minSec + n%(maxSec-minSec+1)
}

// packRarityOrder is the canonical draw order used for deterministic
// fallbacks; it must cover every rarity the engine can emit.
var packRarityOrder = []string{"N", "R", "SR", "SSR", "UR"}

// packPoolRarities defines which rarities each pack type can contain.
// S is the limited pack with the full table; A drops UR; B is the daily pack.
var packPoolRarities = map[string][]string{
	"S": {"N", "R", "SR", "SSR", "UR"},
	"A": {"N", "R", "SR", "SSR"},
	"B": {"N", "R", "SR"},
}

// packCardPools maps pack type -> rarity -> card ids. It is built from
// cards.json at load time so newly added card faces join the drawable pool
// without touching code. Only unlocked cards are drawable; ids are sorted
// for deterministic fallback selection.
var packCardPools = map[string]map[string][]string{}

// buildPackCardPools derives the drawable pools from the loaded card defs.
func buildPackCardPools() {
	pools := make(map[string]map[string][]string, len(packPoolRarities))
	for packType, rarities := range packPoolRarities {
		byRarity := make(map[string][]string, len(rarities))
		for _, rarity := range rarities {
			var ids []string
			for _, def := range cardsByID {
				if def.Rarity == rarity && def.Unlocked {
					ids = append(ids, def.ID)
				}
			}
			sort.Strings(ids)
			byRarity[rarity] = ids
		}
		pools[packType] = byRarity
	}
	packCardPools = pools
}

// pickPackCards maps drawn rarities to real card ids using a seed-shuffled
// order per rarity pool while guaranteeing no duplicate card_def_id in a pack.
func pickPackCards(packType string, rarities []string, seedHex string) []string {
	loadContent()
	if len(packCardPools) == 0 {
		buildPackCardPools()
	}
	pools := packCardPools[packType]
	sum := sha256.Sum256([]byte(seedHex))
	rng := mrand.New(mrand.NewSource(int64(binary.LittleEndian.Uint64(sum[:8]))))

	shuffled := make(map[string][]string, len(pools))
	for r, ids := range pools {
		cp := append([]string(nil), ids...)
		rng.Shuffle(len(cp), func(i, j int) { cp[i], cp[j] = cp[j], cp[i] })
		shuffled[r] = cp
	}

	used := make(map[string]bool, len(rarities))
	out := make([]string, 0, len(rarities))
	for _, rarity := range rarities {
		picked := ""
		for _, id := range shuffled[rarity] {
			if !used[id] {
				picked = id
				break
			}
		}
		if picked == "" {
			for _, fallbackRarity := range packRarityOrder {
				for _, id := range shuffled[fallbackRarity] {
					if !used[id] {
						picked = id
						break
					}
				}
				if picked != "" {
					break
				}
			}
		}
		if picked == "" {
			for _, fallbackRarity := range packRarityOrder {
				for _, def := range cardsByID {
					if def.Rarity == fallbackRarity && def.Unlocked && !used[def.ID] {
						picked = def.ID
						break
					}
				}
				if picked != "" {
					break
				}
			}
		}
		if picked == "" {
			picked = "card-n-01"
		}
		used[picked] = true
		out = append(out, picked)
	}
	return out
}

func rarityRank(r string) int {
	switch r {
	case "UR":
		return 5
	case "SSR":
		return 4
	case "SR":
		return 3
	case "R":
		return 2
	default:
		return 1
	}
}

func topRarityOf(rarities []string) string {
	best := "N"
	bestRank := 0
	for _, r := range rarities {
		if rk := rarityRank(r); rk > bestRank {
			bestRank = rk
			best = r
		}
	}
	return best
}

// startCheckin creates a pending check-in.
func (h *Handler) startCheckin(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(r.Body)
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	var body struct {
		PoiID string `json:"poiId"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if body.PoiID == "" {
		// tolerate snake_case for older clients
		var legacy struct {
			PoiID string `json:"poi_id"`
		}
		_ = json.Unmarshal(raw, &legacy)
		body.PoiID = legacy.PoiID
	}
	loadContent()
	poi, ok := poisByID[body.PoiID]
	if !ok {
		writeError(w, http.StatusBadRequest, "unknown_poi", "点位不存在")
		return
	}
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	// daily cap check
	used, err := h.store.DailyUsed(r.Context(), p.ID, poi.Level)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "daily_check_failed", err.Error())
		return
	}
	if used >= poi.DailyLimit {
		writeError(w, http.StatusConflict, "daily_limit", "今日该点位打卡次数已用完")
		return
	}
	c, err := h.store.CreateCheckin(r.Context(), p.ID, poi.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "create_checkin_failed", err.Error())
		return
	}
	staySec := requiredStaySec(c.ID, poi.ID, poi.Level)
	writeJSON(w, http.StatusOK, map[string]any{
		"id":         c.ID,
		"poi_id":     c.PoiID,
		"stay_sec":   staySec,
		"started_at": time.Unix(c.StartedAt, 0).UTC().Format(time.RFC3339),
	})
}

// completeCheckin validates samples, then grants a pack in one transaction.
func (h *Handler) completeCheckin(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	id := r.PathValue("id")
	c, err := h.store.GetCheckin(r.Context(), p.ID, id)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "打卡记录不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "checkin_failed", err.Error())
		return
	}
	if c.Result != "pending" {
		writeError(w, http.StatusConflict, "already_completed", "该打卡已完成")
		return
	}

	var body struct {
		Samples []engineclient.CheckinSample `json:"samples"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	loadContent()
	poi, ok := poisByID[c.PoiID]
	if !ok {
		writeError(w, http.StatusBadRequest, "unknown_poi", "点位不存在")
		return
	}

	// Engine validates fence/stay/speed rules.
	engineResp, err := h.engine.Checkin(engineclient.CheckinRequest{
		PoiID:        c.PoiID,
		Level:        poi.Level,
		FenceRadiusM: poi.RadiusM,
		StaySec:      requiredStaySec(c.ID, c.PoiID, poi.Level),
		FenceCenter:  &engineclient.FenceCenter{Lat: poi.Lat, Lng: poi.Lng},
		Samples:      body.Samples,
	})
	if err != nil {
		writeError(w, http.StatusBadGateway, "engine_unavailable", "校验服务暂不可用")
		return
	}
	if !engineResp.Valid {
		_ = h.store.CompleteCheckinFailed(r.Context(), p.ID, id, engineResp.Reason)
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"code":    "checkin_invalid",
			"message": engineResp.Reason,
			"next":    "请在点位围栏内停留并完成采样后重试",
		})
		return
	}

	// valid=true: single transaction — checkin success + pack grant + counters + pity.
	pack, err := h.grantPack(r, p, c, poi, engineResp.AccumulatedSec)
	if err != nil {
		if errors.Is(err, store.ErrDailyExhausted) {
			writeError(w, http.StatusConflict, "daily_limit", "今日该点位打卡次数已用完")
			return
		}
		writeError(w, http.StatusInternalServerError, "grant_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"id":          c.ID,
		"result":      "success",
		"accumulated": engineResp.AccumulatedSec,
		"packId":      pack.ID,
		"packType":    pack.PackType,
	})
}

// rollPackType 按点位等级概率 roll 卡包类型：S 点位 S70/A20/B10，A 点位 S20/A60/B20，B 点位 S5/A25/B70。
func rollPackType(level string) string {
	r := mrand.Intn(100)
	switch level {
	case "S":
		if r < 70 {
			return "S"
		}
		if r < 90 {
			return "A"
		}
		return "B"
	case "A":
		if r < 20 {
			return "S"
		}
		if r < 80 {
			return "A"
		}
		return "B"
	default: // "B"
		if r < 5 {
			return "S"
		}
		if r < 30 {
			return "A"
		}
		return "B"
	}
}

// grantPack performs the transactional pack grant after a valid check-in.
func (h *Handler) grantPack(r *http.Request, p *store.Player, c *store.Checkin, poi PoiDef, accumulated int) (*store.Pack, error) {
	ctx := r.Context()
	inventory, err := h.store.GetInventory(ctx, p.ID)
	if err != nil {
		return nil, err
	}
	luckBoost := inventory["lucky-charm"] > 0
	srPlusBonus := 0.0
	if inventory["shengbei-pack-boost"] > 0 {
		srPlusBonus = 0.10
	}
	dustBonusPct := 0
	if inventory["treasure-charm"] > 0 {
		if item, ok := shopItemByID("treasure-charm"); ok {
			dustBonusPct = item.Effect.DustBonusPct
		}
	}
	// 按点位等级概率 roll 包型（S 点位 S70/A20/B10，A 点位 S20/A60/B20，B 点位 S5/A25/B70）
	packType := rollPackType(poi.Level)
	tx, err := h.store.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	pityBefore, err := h.store.GetPity4DTx(ctx, tx, p.ID, packType)
	if err != nil {
		return nil, err
	}

	// 1. mark checkin success
	if _, err := tx.ExecContext(ctx,
		`UPDATE checkins SET result = 'success', completed_at = ? WHERE id = ? AND result = 'pending'`,
		time.Now().Unix(), c.ID); err != nil {
		return nil, err
	}

	// 2. daily counter +1 (in-tx variant)
	if err := h.store.IncrDailyUsedTx(ctx, tx, p.ID, poi.Level); err != nil {
		return nil, err
	}

	// 3. engine gacha for this pack type
	seed, err := newSeedHex()
	if err != nil {
		return nil, err
	}
	gResp, err := h.engine.Gacha(engineclient.GachaRequest{
		SeedHex:     seed,
		PackType:    packType,
		URUnlocked:  true, // 2026-12-05 口径：UR 可开卡包直接抽出，不再有船政任务门禁
		LuckBoost:   luckBoost,
		SRPlusBonus: srPlusBonus,
		Pity: &engineclient.PityState{
			RCount:   pityBefore.RCount,
			SRCount:  pityBefore.SRCount,
			SSRCount: pityBefore.SSRCount,
			URCount:  pityBefore.URCount,
		},
		SsrStreak: pityBefore.SSRCount,
	})
	if err != nil {
		return nil, err
	}

	// 4. map each drawn rarity to a real card id via seed-shuffled selection.
	cardIDs := pickPackCards(packType, gResp.Cards, gResp.Seed)

	pack := &store.Pack{
		ID:             newPackID(),
		PlayerID:       p.ID,
		PackType:       packType,
		PoiID:          poi.ID,
		Seed:           gResp.Seed,
		CardIDs:        cardIDs,
		IdempotencyKey: c.ID,
	}
	if _, err := h.store.CreatePackTx(ctx, tx, pack); err != nil {
		return nil, err
	}
	if luckBoost || dustBonusPct > 0 {
		if err := h.store.SetPackBonusTx(ctx, tx, pack.ID, luckBoost, dustBonusPct); err != nil {
			return nil, err
		}
	}
	if luckBoost {
		used, err := h.store.ConsumeItemTx(ctx, tx, p.ID, "lucky-charm")
		if err != nil {
			return nil, err
		}
		if !used {
			return nil, errors.New("lucky charm vanished")
		}
	}
	if srPlusBonus > 0 {
		used, err := h.store.ConsumeItemTx(ctx, tx, p.ID, "shengbei-pack-boost")
		if err != nil {
			return nil, err
		}
		if !used {
			return nil, errors.New("shengbei pack boost vanished")
		}
	}
	if dustBonusPct > 0 {
		used, err := h.store.ConsumeItemTx(ctx, tx, p.ID, "treasure-charm")
		if err != nil {
			return nil, err
		}
		if !used {
			return nil, errors.New("treasure charm vanished")
		}
	}

	// 5. 4D pity update + immutable audit log
	nextPity := store.PityState{
		PackType:      packType,
		PacksSinceSsr: gResp.PityAfter.SSRCount,
		RCount:        gResp.PityAfter.RCount,
		SRCount:       gResp.PityAfter.SRCount,
		SSRCount:      gResp.PityAfter.SSRCount,
		URCount:       gResp.PityAfter.URCount,
		TotalDraws:    pityBefore.TotalDraws + 1,
	}
	if err := h.store.UpsertPity4DTx(ctx, tx, p.ID, nextPity); err != nil {
		return nil, err
	}
	trig := ""
	if gResp.TriggeredPity != nil {
		trig = *gResp.TriggeredPity
	}
	if err := h.store.InsertGachaLogTx(ctx, tx, store.GachaLogEntry{
		ID:            "glog-" + newPackID(),
		PlayerID:      p.ID,
		PackID:        pack.ID,
		PackType:      packType,
		DrawIndex:     nextPity.TotalDraws,
		TopRarity:     topRarityOf(gResp.Cards),
		CardIDs:       cardIDs,
		TriggeredPity: trig,
		Seed:          gResp.Seed,
	}); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return pack, nil
}

// openPack reveals stored card ids; idempotent while opened_at IS NULL.
func (h *Handler) openPack(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	id := r.PathValue("id")
	pack, err := h.store.GetPack(r.Context(), p.ID, id)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "卡包不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "pack_failed", err.Error())
		return
	}
	if pack.Status == "opened" {
		writeJSON(w, http.StatusOK, h.packView(pack))
		return
	}
	opened, err := h.store.OpenPack(r.Context(), p.ID, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "open_failed", err.Error())
		return
	}
	if !opened {
		writeJSON(w, http.StatusOK, h.packView(pack))
		return
	}
	pack.Status = "opened"
	now := time.Now().Unix()
	pack.OpenedAt = &now
	writeJSON(w, http.StatusOK, h.packView(pack))
}

func (h *Handler) packView(pack *store.Pack) map[string]any {
	loadContent()
	cards := make([]map[string]any, 0, len(pack.CardIDs))
	for _, id := range pack.CardIDs {
		def := cardsByID[id]
		cards = append(cards, map[string]any{
			"card_def_id": id,
			"name":        def.Name,
			"rarity":      def.Rarity,
		})
	}
	return map[string]any{
		"pack_id":    pack.ID,
		"pack_type":  pack.PackType,
		"poi_id":     pack.PoiID,
		"card_ids":   pack.CardIDs,
		"cards":      cards,
		"status":     pack.Status,
		"granted_at": time.Unix(pack.GrantedAt, 0).UTC().Format(time.RFC3339),
	}
}

// settlePack writes user_cards + dust summary in one transaction; idempotent.
func (h *Handler) settlePack(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	id := r.PathValue("id")
	pack, err := h.store.GetPack(r.Context(), p.ID, id)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "卡包不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "pack_failed", err.Error())
		return
	}
	if pack.Status != "opened" {
		writeError(w, http.StatusConflict, "not_opened", "请先开包")
		return
	}

	result, err := h.store.SettlePackTx(r.Context(), p.ID, pack)
	if err != nil {
		if errors.Is(err, store.ErrAlreadySettled) {
			// idempotent: return the already-settled result
			settled, dust, newCards, dups, err2 := h.store.SettlePackSummary(r.Context(), p.ID, pack)
			if err2 != nil {
				writeError(w, http.StatusInternalServerError, "settle_failed", err2.Error())
				return
			}
			enrichSettled(newCards)
			enrichSettled(dups)
			writeJSON(w, http.StatusOK, map[string]any{
				"settled":     settled,
				"dust_earned": dust,
				"new_cards":   newCards,
				"duplicates":  dups,
			})
			return
		}
		writeError(w, http.StatusInternalServerError, "settle_failed", err.Error())
		return
	}
	enrichSettled(result.NewCards)
	enrichSettled(result.Duplicates)
	writeJSON(w, http.StatusOK, map[string]any{
		"settled":     result.Settled,
		"dust_earned": result.DustEarned,
		"new_cards":   result.NewCards,
		"duplicates":  result.Duplicates,
	})
}

// enrichSettled fills Name/Rarity from the card catalog; the store layer
// cannot see cardsByID, so the api package enriches at the response boundary.
func enrichSettled(cards []store.SettledCard) {
	for i := range cards {
		if def, ok := cardsByID[cards[i].CardDefID]; ok {
			cards[i].Name = def.Name
			cards[i].Rarity = def.Rarity
		}
	}
}

// dustCard decomposes a duplicate card (single card settle).
func (h *Handler) dustCard(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	id := r.PathValue("id") // user card id
	card, err := h.store.UserCardByID(r.Context(), p.ID, id)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "卡牌不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "card_failed", err.Error())
		return
	}
	if card.Decomposed {
		writeError(w, http.StatusConflict, "already_decomposed", "该卡已分解")
		return
	}
	if locked, err := h.store.CardLockedInBattle(r.Context(), card.ID); err == nil && locked {
		writeError(w, http.StatusConflict, "card_in_battle", "该卡正在对战中，无法分解")
		return
	}
	loadContent()
	def := cardsByID[card.CardDefID]
	reward := dustReward(def.Rarity)
	if reward == 0 {
		writeError(w, http.StatusBadRequest, "no_dust", "该卡分解无粉尘奖励")
		return
	}
	if err := h.store.DecomposeCardTx(r.Context(), p.ID, card, reward); err != nil {
		switch {
		case errors.Is(err, store.ErrDailyExhausted):
			writeError(w, http.StatusConflict, "daily_limit", "今日分解上限已达")
		case errors.Is(err, store.ErrLastCopy):
			writeError(w, http.StatusConflict, "last_copy", "至少要保留一张，不能分解最后一张")
		case errors.Is(err, store.ErrNoDuplicate):
			writeError(w, http.StatusBadRequest, "no_duplicate", "没有可分解的重复卡")
		case errors.Is(err, store.ErrCardLocked):
			writeError(w, http.StatusConflict, "card_in_battle", "该卡正在对战中，无法分解")
		case errors.Is(err, store.ErrNotFound):
			writeError(w, http.StatusConflict, "already_decomposed", "该卡已分解")
		default:
			writeError(w, http.StatusInternalServerError, "decompose_failed", err.Error())
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"card_id":     card.ID,
		"card_def_id": card.CardDefID,
		"dust_earned": reward,
	})
}

// decomposeCardDef decomposes one or more duplicate copies of a card
// definition. The last copy is always preserved.
func (h *Handler) decomposeCardDef(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	cardDefID := r.PathValue("id")
	loadContent()
	def, exists := cardsByID[cardDefID]
	if !exists {
		writeError(w, http.StatusNotFound, "not_found", "卡牌不存在")
		return
	}
	var body struct {
		Count    int    `json:"count"`
		Currency string `json:"currency"`
	}
	if r.ContentLength > 0 {
		if err := decodeJSON(r, &body); err != nil {
			writeError(w, http.StatusBadRequest, "bad_request", err.Error())
			return
		}
	}
	currency := body.Currency
	if currency == "" {
		currency = store.CurrencyDust
	}
	if currency == store.CurrencyFragment {
		if fragmentReward(def.Rarity) <= 0 {
			writeError(w, http.StatusBadRequest, "no_fragments", "该卡分解无碎片奖励")
			return
		}
	} else if dustReward(def.Rarity) <= 0 {
		writeError(w, http.StatusBadRequest, "no_dust", "该卡分解无粉尘奖励")
		return
	}
	result, err := h.store.DecomposeDuplicatesCurrencyTx(r.Context(), p.ID, cardDefID, body.Count, currency)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrDailyExhausted):
			writeError(w, http.StatusConflict, "daily_limit", "今日分解上限已达")
		case errors.Is(err, store.ErrLastCopy):
			writeError(w, http.StatusConflict, "last_copy", "至少要保留一张，不能分解最后一张")
		case errors.Is(err, store.ErrNoDuplicate):
			writeError(w, http.StatusBadRequest, "no_duplicate", "没有可分解的重复卡")
		default:
			writeError(w, http.StatusInternalServerError, "decompose_failed", err.Error())
		}
		return
	}
	dust, _ := h.store.ListDust(r.Context(), p.ID)
	if dust == nil {
		dust = []store.DustBalance{}
	}
	fragments, _ := h.store.FragmentBalance(r.Context(), p.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"card_def_id":       result.CardDefID,
		"currency":          result.Currency,
		"decomposed":        result.Decomposed,
		"remaining":         result.Remaining,
		"dust_earned":       result.DustEarned,
		"fragments_earned":  result.FragmentsEarned,
		"dust":              dust,
		"fragments_balance": fragments,
	})
}

// fragmentReward mirrors shared/odds.json economy.fragmentsPerDuplicate
// (N1/R1/SR2/SSR6/UR12).
func fragmentReward(rarity string) int {
	loadContent()
	if v, ok := odds.Economy.FragmentsPerDuplicate[rarity]; ok {
		return v
	}
	return 0
}

// dustReward mirrors shared/odds.json economy.dustPerDuplicate
// (N2/R6/SR20/SSR60/UR120).
func dustReward(rarity string) int {
	loadContent()
	if v, ok := odds.Economy.DustPerDuplicate[rarity]; ok {
		return v
	}
	return 0
}

// exchangeCard spends dust for a target card (monthly cap 2).
func (h *Handler) exchangePack(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var body struct {
		PackType string `json:"pack_type"`
		PoiID    string `json:"poi_id"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if body.PackType != "S" && body.PackType != "A" && body.PackType != "B" {
		writeError(w, http.StatusBadRequest, "invalid_pack_type", "卡包类型无效")
		return
	}
	if body.PoiID == "" {
		body.PoiID = "poi-sanfang"
	}
	loadContent()
	if _, ok := poisByID[body.PoiID]; !ok {
		writeError(w, http.StatusBadRequest, "unknown_poi", "点位不存在")
		return
	}
	// 2026-12-05 口径：S/A/B 包兑换取消每月 2 次上限，不设次数限制；
	// 仍按 exchangeCost 扣尘并写账本，同时参与 4D 保底累计与圣杯祈福加成。
	ctx := r.Context()
	tx, err := h.store.DB.BeginTx(ctx, nil)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
		return
	}
	defer tx.Rollback()

	pityBefore, err := h.store.GetPity4DTx(ctx, tx, p.ID, body.PackType)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
		return
	}
	srPlusBonus := 0.0
	if usedBoost, err := h.store.ConsumeItemTx(ctx, tx, p.ID, "shengbei-pack-boost"); err == nil && usedBoost {
		srPlusBonus = 0.10
	}

	seed, err := newSeedHex()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "seed_failed", err.Error())
		return
	}
	gResp, err := h.engine.Gacha(engineclient.GachaRequest{
		SeedHex:     seed,
		PackType:    body.PackType,
		URUnlocked:  true, // 开卡包即有机会出 UR（含尘兑换所得卡包）
		LuckBoost:   false,
		SRPlusBonus: srPlusBonus,
		Pity: &engineclient.PityState{
			RCount:   pityBefore.RCount,
			SRCount:  pityBefore.SRCount,
			SSRCount: pityBefore.SSRCount,
			URCount:  pityBefore.URCount,
		},
		SsrStreak: pityBefore.SSRCount,
	})
	if err != nil {
		writeError(w, http.StatusBadGateway, "engine_unavailable", "校验服务暂不可用")
		return
	}
	cardIDs := pickPackCards(body.PackType, gResp.Cards, gResp.Seed)
	if len(cardIDs) == 0 {
		writeError(w, http.StatusInternalServerError, "empty_pool", "卡池为空")
		return
	}
	packID := "pack-exc-" + newPackID()
	if err := h.store.ExchangePackTx(ctx, tx, p.ID, body.PackType, body.PoiID, cardIDs, packID); err != nil {
		if errors.Is(err, store.ErrNotEnoughDust) {
			writeError(w, http.StatusConflict, "not_enough_dust", "粉尘不足")
			return
		}
		writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
		return
	}
	nextPity := store.PityState{
		PackType:      body.PackType,
		PacksSinceSsr: gResp.PityAfter.SSRCount,
		RCount:        gResp.PityAfter.RCount,
		SRCount:       gResp.PityAfter.SRCount,
		SSRCount:      gResp.PityAfter.SSRCount,
		URCount:       gResp.PityAfter.URCount,
		TotalDraws:    pityBefore.TotalDraws + 1,
	}
	if err := h.store.UpsertPity4DTx(ctx, tx, p.ID, nextPity); err != nil {
		writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
		return
	}
	trig := ""
	if gResp.TriggeredPity != nil {
		trig = *gResp.TriggeredPity
	}
	if err := h.store.InsertGachaLogTx(ctx, tx, store.GachaLogEntry{
		ID:            "glog-" + newPackID(),
		PlayerID:      p.ID,
		PackID:        packID,
		PackType:      body.PackType,
		DrawIndex:     nextPity.TotalDraws,
		TopRarity:     topRarityOf(gResp.Cards),
		CardIDs:       cardIDs,
		TriggeredPity: trig,
		Seed:          gResp.Seed,
	}); err != nil {
		writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
		return
	}
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
		return
	}
	pack, err := h.store.GetPack(ctx, p.ID, packID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
		return
	}
	// 兑换扣了坊巷尘：回写菜总存档镜像，避免客户端下一次存档 PUT 重复计入。
	_ = h.store.SyncCZMirror(ctx, p.ID)
	writeJSON(w, http.StatusOK, h.packView(pack))
}

// collection returns volumes progress, owned cards, set completion.
func (h *Handler) collection(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	loadContent()
	owned, err := h.store.OwnedCardDefs(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "collection_failed", err.Error())
		return
	}
	ownedCards := make([]map[string]any, 0)
	for id, def := range cardsByID {
		entry := map[string]any{
			"card_def_id": id,
			"name":        def.Name,
			"rarity":      def.Rarity,
			"poi_id":      def.PoiID,
			"volume_id":   def.VolumeID,
			"art_url":     def.ArtURL,
			"desc":        def.Desc,
			"story":       def.Story,
			"culture":     def.Culture,
			"knowledge":   def.Knowledge,
			"owned":       false,
			"count":       0,
			"duplicates":  0,
		}
		if n, ok := owned[id]; ok {
			entry["owned"] = true
			entry["count"] = n
			if n > 1 {
				entry["duplicates"] = n - 1
			}
			ownedCards = append(ownedCards, entry)
		}
	}

	volumes := make([]map[string]any, 0, len(volumesDef()))
	for _, v := range volumesDef() {
		count := 0
		for _, c := range cardsByID {
			if c.VolumeID == v.ID {
				if _, ok := owned[c.ID]; ok {
					count++
				}
			}
		}
		volumes = append(volumes, map[string]any{
			"id":        v.ID,
			"name":      v.Name,
			"progress":  count,
			"cardCount": v.CardCount,
		})
	}

	setStates := make([]map[string]any, 0, len(sets))
	for _, s := range sets {
		have := 0
		for _, id := range s.CardIDs {
			if _, ok := owned[id]; ok {
				have++
			}
		}
		setStates = append(setStates, map[string]any{
			"id":       s.ID,
			"name":     s.Name,
			"complete": have == len(s.CardIDs),
			"have":     have,
			"total":    len(s.CardIDs),
			"reward":   s.Reward,
		})
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"volumes": volumes,
		"cards":   ownedCards,
		"sets":    setStates,
	})
}

func volumesDef() []VolumeDef { loadContent(); return volumes }

// dustBalances is the lightweight read used by the main SPA when the caizong
// iframe reports that the shared wallet changed.
func (h *Handler) dustBalances(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	dust, err := h.store.ListDust(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "dust_failed", err.Error())
		return
	}
	if dust == nil {
		dust = []store.DustBalance{}
	}
	fragments, _ := h.store.FragmentBalance(r.Context(), p.ID)
	writeJSON(w, http.StatusOK, map[string]any{"dust": dust, "fragments": fragments})
}

// records returns check-in + pack history.
func (h *Handler) records(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	checkins, err := h.store.ListCheckins(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "records_failed", err.Error())
		return
	}
	packs, err := h.store.ListPacks(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "records_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"checkins": checkins,
		"packs":    packs,
	})
}

// odds returns the embedded odds table.
func (h *Handler) odds(w http.ResponseWriter, r *http.Request) {
	loadContent()
	writeJSON(w, http.StatusOK, map[string]any{
		"config_version": odds.ConfigVersion,
		"packs":          odds.Packs,
		"economy": map[string]any{
			"dust_per_duplicate":        odds.Economy.DustPerDuplicate,
			"daily_decompose_limit":     odds.Economy.DailyDecomposeLimit,
			"exchange_cost":             map[string]int{"S": 300, "A": 180, "B": 120},
			"ssr_duplicate_goes_to_set": odds.Economy.SSrDuplicateGoesToSet,
		},
	})
}

// leaderboard ranks players by packs opened this week.
func (h *Handler) leaderboard(w http.ResponseWriter, r *http.Request) {
	week := r.URL.Query().Get("week")
	entries, err := h.store.WeeklyLeaderboard(r.Context(), week, 50)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "leaderboard_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entries": entries})
}

// bootstrap returns player state + CSRF token.
func (h *Handler) bootstrapImpl(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		// First load / after logout: mint an anonymous session so the SPA has a
		// stable player id and CSRF token without an extra error round-trip.
		created, err := h.store.CreatePlayer(r.Context())
		if err != nil {
			writeError(w, http.StatusInternalServerError, "create_player_failed", err.Error())
			return
		}
		if _, err := h.setSessionCookie(w, r, created.ID); err != nil {
			writeError(w, http.StatusInternalServerError, "create_session_failed", err.Error())
			return
		}
		p = created
	}
	csrf := h.csrfFor(p.ID)

	packs, err := h.store.ListPacks(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "bootstrap_failed", err.Error())
		return
	}
	packViews := make([]map[string]any, 0, len(packs))
	for _, pack := range packs {
		packViews = append(packViews, h.packView(pack))
	}
	cards, err := h.store.ListUserCards(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "bootstrap_failed", err.Error())
		return
	}
	// 与 /api/v1/collection 同口径：每张卡一条并按副本数聚合。
	// 前端副本数（图鉴 ×N、对战赌注选卡）依赖 count，不再靠行数这种隐式语义。
	cardViews := make([]map[string]any, 0)
	cardIndex := make(map[string]int, len(cards))
	for _, card := range cards {
		if i, ok := cardIndex[card.CardDefID]; ok {
			cardViews[i]["count"] = cardViews[i]["count"].(int) + 1
			if card.IsNew {
				cardViews[i]["is_new"] = true
			}
			if !card.Settled {
				cardViews[i]["settled"] = false
			}
			continue
		}
		cardIndex[card.CardDefID] = len(cardViews)
		cardViews = append(cardViews, map[string]any{
			"id":          card.ID,
			"pack_id":     card.PackID,
			"card_def_id": card.CardDefID,
			"poi_id":      card.PoiID,
			"obtained_at": time.Unix(card.ObtainedAt, 0).UTC().Format(time.RFC3339),
			"source":      card.Source,
			"is_new":      card.IsNew,
			"settled":     card.Settled,
			"count":       1,
		})
	}
	dust, err := h.store.ListDust(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "bootstrap_failed", err.Error())
		return
	}
	fragments, _ := h.store.FragmentBalance(r.Context(), p.ID)
	caizong := map[string]any{"linked": false}
	if snap, err := h.store.CZSnapshot(r.Context(), p.ID); err == nil {
		caizong = map[string]any{
			"linked":       true,
			"trips":        snap.Trips,
			"postcards":    snap.Postcards,
			"stamps":       snap.Stamps,
			"achievements": snap.Achievements,
			"shopLevel":    snap.ShopLevel,
		}
	}
	pity, err := h.store.ListPity(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "bootstrap_failed", err.Error())
		return
	}
	checkins, err := h.store.ListCheckins(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "bootstrap_failed", err.Error())
		return
	}
	checkinViews := make([]map[string]any, 0, len(checkins))
	for _, c := range checkins {
		var completed any
		if c.CompletedAt != nil {
			completed = time.Unix(*c.CompletedAt, 0).UTC().Format(time.RFC3339)
		}
		checkinViews = append(checkinViews, map[string]any{
			"id":           c.ID,
			"poi_id":       c.PoiID,
			"started_at":   time.Unix(c.StartedAt, 0).UTC().Format(time.RFC3339),
			"completed_at": completed,
			"result":       c.Result,
			"fail_reason":  c.FailReason,
		})
	}

	// 故事模式进度：幕位置、已完成步骤、累计解锁。失败不阻断主流程的其余部分，
	// 但这里直接返回错误更稳妥——剧情解锁是首屏门禁的一部分。
	storyView, storyErr := h.storyView(r.Context(), p.ID)
	if storyErr != nil {
		writeError(w, http.StatusInternalServerError, "bootstrap_failed", storyErr.Error())
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"playerId":      p.ID,
		"mode":          "real",
		"csrfToken":     csrf,
		"configVersion": oddsConfigVersion(),
		"account":       h.accountView(r, p),
		"packs":         packViews,
		"cards":         cardViews,
		"dust":          dust,
		"fragments":     fragments,
		"caizong":       caizong,
		"pity":          pity,
		"checkins":      checkinViews,
		"daily":         map[string]int{},
		"story":         storyView,
	})
}

// csrfFor returns a stable per-player CSRF token (deterministic from session).
func (h *Handler) csrfFor(playerID string) string {
	return csrfTokenFor(playerID)
}

// csrfTokenFor derives a deterministic CSRF token from the player id.
func csrfTokenFor(playerID string) string {
	return "csrf-" + hashHex(playerID)[:32]
}

func hashHex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

// newSeedHex returns a 64-hex-char seed for the engine.
func newSeedHex() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// newPackID returns a pack instance id.
func newPackID() string {
	id, err := store.NewPackID()
	if err != nil {
		return fmt.Sprintf("pack-%d", time.Now().UnixNano())
	}
	return "pack-" + id
}

// oddsConfigVersion returns the embedded odds config version.
func oddsConfigVersion() string {
	loadContent()
	if odds.ConfigVersion == "" {
		return "2026-12-03.1"
	}
	return odds.ConfigVersion
}
