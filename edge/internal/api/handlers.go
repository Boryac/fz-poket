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

// rarityAt picks the next card id for a drawn rarity. The seen counter
// distributes repeated rarities, while used guarantees a pack never contains
// the same card id twice (user_cards has a unique (pack_id, card_def_id)).
// Fallbacks walk a fixed rarity order so the result is deterministic.
func rarityAt(packType, rarity string, seen map[string]int, used map[string]bool) string {
	loadContent()
	if len(packCardPools) == 0 {
		buildPackCardPools()
	}
	pools := packCardPools[packType]
	ids := pools[rarity]
	for offset := 0; offset < len(ids); offset++ {
		id := ids[(seen[rarity]+offset)%len(ids)]
		if !used[id] {
			seen[rarity]++
			used[id] = true
			return id
		}
	}
	// Fall back across the pack's rarity table in canonical order, then to
	// any unlocked card not yet used in this pack.
	for _, fallbackRarity := range packRarityOrder {
		for _, id := range pools[fallbackRarity] {
			if !used[id] {
				used[id] = true
				return id
			}
		}
	}
	for _, fallbackRarity := range packRarityOrder {
		for _, def := range cardsByID {
			if def.Rarity == fallbackRarity && def.Unlocked && !used[def.ID] {
				used[def.ID] = true
				return def.ID
			}
		}
	}
	return "card-n-01"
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
	dustBonusPct := 0
	if inventory["treasure-charm"] > 0 {
		if item, ok := shopItemByID("treasure-charm"); ok {
			dustBonusPct = item.Effect.DustBonusPct
		}
	}
	// 按点位等级概率 roll 包型（S 点位 S70/A20/B10，A 点位 S20/A60/B20，B 点位 S5/A25/B70）
	packType := rollPackType(poi.Level)
	pityBefore, err := h.store.GetPity(ctx, p.ID, packType)
	if err != nil {
		return nil, err
	}
	tx, err := h.store.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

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
		SeedHex:    seed,
		PackType:   packType,
		URUnlocked: false, // UR unlock requires shipyard task (W1 scope)
		LuckBoost:  luckBoost,
		SsrStreak:  pityBefore,
	})
	if err != nil {
		return nil, err
	}

	// 4. map each drawn rarity to a real card id; a rarity-keyed mapping is
	// required for the lucky charm to have a visible effect.
	cardIDs := make([]string, 0, len(gResp.Cards))
	seen := make(map[string]int)
	used := make(map[string]bool)
	for _, rarity := range gResp.Cards {
		cardIDs = append(cardIDs, rarityAt(packType, rarity, seen, used))
	}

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
	if dustBonusPct > 0 {
		used, err := h.store.ConsumeItemTx(ctx, tx, p.ID, "treasure-charm")
		if err != nil {
			return nil, err
		}
		if !used {
			return nil, errors.New("treasure charm vanished")
		}
	}

	// 5. pity update: packs since last SSR for this pack type
	hasSSR := false
	for _, rarity := range gResp.Cards {
		if rarity == "SSR" || rarity == "UR" {
			hasSSR = true
			break
		}
	}
	nextPity := pityBefore + 1
	if hasSSR {
		nextPity = 0
	}
	if err := h.store.UpsertPityTx(ctx, tx, p.ID, packType, nextPity); err != nil {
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
	if card.Settled {
		writeError(w, http.StatusConflict, "already_settled", "该卡已结算")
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
		if errors.Is(err, store.ErrDailyExhausted) {
			writeError(w, http.StatusConflict, "daily_limit", "今日分解上限已达")
			return
		}
		writeError(w, http.StatusInternalServerError, "decompose_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"card_id":     card.ID,
		"card_def_id": card.CardDefID,
		"dust_earned": reward,
	})
}

// dustReward mirrors shared/odds.json economy.dustPerDuplicate (N2/SR20/SSR0/UR0).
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
	// resolve card ids from the pack type's pool (same logic as grantPack)
	loadContent()
	poolRarities := map[string][]string{
		"S": {"N", "R", "SR", "SSR", "UR"},
		"A": {"N", "R", "SR", "SSR"},
		"B": {"N", "R", "SR"},
	}
	cardIDs := make([]string, 0)
	seen := make(map[string]int)
	used := make(map[string]bool)
	count := 4 // fixed count for exchange packs (similar to a B pack)
	for _, rarity := range poolRarities[body.PackType] {
		for i := 0; i < count; i++ {
			id := rarityAt(body.PackType, rarity, seen, used)
			if id == "" {
				continue
			}
			cardIDs = append(cardIDs, id)
			if len(cardIDs) >= count {
				break
			}
		}
		if len(cardIDs) >= count {
			break
		}
	}
	if len(cardIDs) == 0 {
		writeError(w, http.StatusInternalServerError, "empty_pool", "卡池为空")
		return
	}
	pack, err := h.store.ExchangePack(r.Context(), p.ID, body.PackType, body.PoiID, cardIDs)
	if err != nil {
		if errors.Is(err, store.ErrNotEnoughDust) {
			writeError(w, http.StatusConflict, "not_enough_dust", "粉尘不足")
			return
		}
		writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
		return
	}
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
		}
		if n, ok := owned[id]; ok {
			entry["owned"] = true
			entry["count"] = n
			ownedCards = append(ownedCards, entry)
		}
	}

	volumes := make([]map[string]any, 0, len(volumesDef()))
	for _, v := range volumesDef() {
		count := 0
		for _, c := range cardsByID {
			if c.VolumeID == v.ID {
				if n, ok := owned[c.ID]; ok {
					count += n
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
	cardViews := make([]map[string]any, 0, len(cards))
	for _, card := range cards {
		cardViews = append(cardViews, map[string]any{
			"id":          card.ID,
			"pack_id":     card.PackID,
			"card_def_id": card.CardDefID,
			"poi_id":      card.PoiID,
			"obtained_at": time.Unix(card.ObtainedAt, 0).UTC().Format(time.RFC3339),
			"source":      card.Source,
			"is_new":      card.IsNew,
			"settled":     card.Settled,
		})
	}
	dust, err := h.store.ListDust(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "bootstrap_failed", err.Error())
		return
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

	writeJSON(w, http.StatusOK, map[string]any{
		"playerId":      p.ID,
		"mode":          "real",
		"csrfToken":     csrf,
		"configVersion": oddsConfigVersion(),
		"account":       h.accountView(r, p),
		"packs":         packViews,
		"cards":         cardViews,
		"dust":          dust,
		"pity":          pity,
		"checkins":      checkinViews,
		"daily":         map[string]int{},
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
