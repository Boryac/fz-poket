package api

import (
	"errors"
	"net/http"

	"fzd/internal/engineclient"
	"fzd/internal/store"
)

func (h *Handler) divinationStatus(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	ctx := r.Context()
	status, err := h.store.GetDivinationStatus(ctx, p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "divination_failed", err.Error())
		return
	}
	logs, err := h.store.ListDivinationLogs(ctx, p.ID, 30)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "divination_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  status,
		"history": logs,
	})
}

func (h *Handler) divinationThrow(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var body struct {
		TriggerMode string `json:"trigger_mode"`
	}
	_ = decodeJSON(r, &body)
	mode := body.TriggerMode
	switch mode {
	case "shake", "flip", "button":
	default:
		mode = "button"
	}

	seed, err := newSeedHex()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "seed_failed", err.Error())
		return
	}
	engResp, err := h.engine.Divination(engineclient.DivinationRequest{SeedHex: seed})
	if err != nil {
		writeError(w, http.StatusBadGateway, "engine_unavailable", "祈福服务暂不可用")
		return
	}

	ctx := r.Context()
	logID := "div-" + newPackID()
	status, entry, err := h.store.RecordDivination(ctx, p.ID, engResp.Result, mode, engResp.Seed, logID)
	if err != nil {
		if errors.Is(err, store.ErrAlreadyDivinedToday) {
			writeError(w, http.StatusConflict, "already_divined_today", "今日已掷圣杯，请明日再来")
			return
		}
		writeError(w, http.StatusInternalServerError, "divination_failed", err.Error())
		return
	}
	logs, _ := h.store.ListDivinationLogs(ctx, p.ID, 30)
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  status,
		"entry":   entry,
		"history": logs,
	})
}
