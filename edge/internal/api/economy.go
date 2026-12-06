package api

import (
	"errors"
	"net/http"
	"strconv"

	"fzd/internal/store"
)

// economySummary is the single read model proving that the main game, the
// caizong side-game and card battle all point at the same player/economy rows.
func (h *Handler) economySummary(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	dust, err := h.store.TotalDust(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "economy_failed", err.Error())
		return
	}
	fragments, err := h.store.FragmentBalance(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "economy_failed", err.Error())
		return
	}
	unique, total, err := h.store.CardStats(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "economy_failed", err.Error())
		return
	}

	caizong := map[string]any{"linked": false}
	snap, err := h.store.CZSnapshot(r.Context(), p.ID)
	switch {
	case err == nil:
		caizong = map[string]any{
			"linked":           true,
			"trips":            snap.Trips,
			"tripsToday":       snap.TripsToday,
			"postcards":        snap.Postcards,
			"specialPostcards": snap.SpecialPostcards,
			"stamps":           snap.Stamps,
			"achievements":     snap.Achievements,
			"shopLevel":        snap.ShopLevel,
			"updatedAt":        snap.UpdatedAt,
		}
	case errors.Is(err, store.ErrNoCZSave):
		// 尚未进入过菜总：链未建立，但余额仍是同一份。
	default:
		writeError(w, http.StatusInternalServerError, "economy_failed", err.Error())
		return
	}
	battleMatches, battleWins, err := h.store.BattleStats(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "economy_failed", err.Error())
		return
	}
	entries, err := h.store.ListLedger(r.Context(), p.ID, "", 10)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "economy_failed", err.Error())
		return
	}
	if entries == nil {
		entries = []store.LedgerEntry{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"playerId":  p.ID,
		"dust":      dust,
		"fragments": fragments,
		"cards": map[string]any{
			"unique":     unique,
			"total":      total,
			"duplicates": total - unique,
		},
		"caizong": caizong,
		"battle": map[string]any{
			"matches": battleMatches,
			"wins":    battleWins,
		},
		"ledger": entries,
	})
}

// economyLedger exposes the traceable source/destination history.
func (h *Handler) economyLedger(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	currency := r.URL.Query().Get("currency")
	if currency != "" && currency != store.CurrencyDust && currency != store.CurrencyFragment {
		writeError(w, http.StatusBadRequest, "bad_currency", "currency 只能是 dust 或 fragment")
		return
	}
	limit := 50
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	entries, err := h.store.ListLedger(r.Context(), p.ID, currency, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "ledger_failed", err.Error())
		return
	}
	if entries == nil {
		entries = []store.LedgerEntry{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"entries": entries})
}

// fragmentExchange is the authoritative, idempotent dust<->fragment conversion.
// The caizong client normally predicts locally and syncs via /api/save; this
// endpoint exists so scripts/tests and future clients can move value without
// relying on a client-authored balance.
func (h *Handler) fragmentExchange(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var body struct {
		Direction string `json:"direction"`
		Count     int    `json:"count"`
		RequestID string `json:"requestId"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	if body.Direction != "dust-to-fragments" && body.Direction != "fragments-to-dust" {
		writeError(w, http.StatusBadRequest, "bad_direction", "不支持的兑换方向")
		return
	}
	if body.Count <= 0 || body.Count > 100000 {
		writeError(w, http.StatusBadRequest, "bad_count", "兑换数量不合法")
		return
	}
	if !validRequestID(body.RequestID) {
		writeError(w, http.StatusBadRequest, "bad_request_id", "缺少有效的幂等请求号")
		return
	}
	rate := store.FragmentDustRate
	if rate <= 0 {
		rate = 10
	}
	idem := "fragment-exchange:" + p.ID + ":" + body.RequestID

	tx, err := h.store.DB.BeginTx(r.Context(), nil)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
		return
	}
	defer tx.Rollback()

	seen, err := h.store.LedgerSeenTx(r.Context(), tx, idem+":dust")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
		return
	}
	if seen {
		_ = tx.Rollback()
		dust, _ := h.store.TotalDust(r.Context(), p.ID)
		fragments, _ := h.store.FragmentBalance(r.Context(), p.ID)
		writeJSON(w, http.StatusOK, map[string]any{
			"ok": true, "already": true, "direction": body.Direction,
			"dust": dust, "fragments": fragments, "rate": rate,
		})
		return
	}

	dustDelta, fragmentDelta := 0, 0
	switch body.Direction {
	case "dust-to-fragments":
		cost := body.Count * rate
		if err := h.store.SpendDustTx(r.Context(), tx, p.ID, cost); err != nil {
			if errors.Is(err, store.ErrNotEnoughDust) {
				writeError(w, http.StatusConflict, "not_enough_dust", "坊巷尘不足")
				return
			}
			writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
			return
		}
		if err := h.store.AddFragmentsTx(r.Context(), tx, p.ID, body.Count); err != nil {
			writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
			return
		}
		dustDelta, fragmentDelta = -cost, body.Count
	case "fragments-to-dust":
		if err := h.store.SpendFragmentsTx(r.Context(), tx, p.ID, body.Count); err != nil {
			if errors.Is(err, store.ErrNotEnoughFragments) {
				writeError(w, http.StatusConflict, "not_enough_fragments", "碎片不足")
				return
			}
			writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
			return
		}
		credit := body.Count * rate
		if err := h.store.AddDust(r.Context(), tx, p.ID, store.CZDustPOI, credit); err != nil {
			writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
			return
		}
		dustDelta, fragmentDelta = credit, -body.Count
	}
	if _, err := h.store.AppendLedgerTx(r.Context(), tx, p.ID, store.CurrencyDust, dustDelta,
		"fragment_exchange", "request", body.RequestID, idem+":dust"); err != nil {
		writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
		return
	}
	if _, err := h.store.AppendLedgerTx(r.Context(), tx, p.ID, store.CurrencyFragment, fragmentDelta,
		"fragment_exchange", "request", body.RequestID, idem+":fragment"); err != nil {
		writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
		return
	}
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "exchange_failed", err.Error())
		return
	}
	dust, _ := h.store.TotalDust(r.Context(), p.ID)
	fragments, _ := h.store.FragmentBalance(r.Context(), p.ID)
	// 钱包已在服务端变更：回写 cz_saves 镜像，避免客户端下一次存档 PUT
	// 把旧镜像差值当作增量再记一次（重复入账）。
	_ = h.store.SyncCZMirror(r.Context(), p.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "already": false, "direction": body.Direction,
		"dust": dust, "fragments": fragments, "rate": rate,
	})
}
