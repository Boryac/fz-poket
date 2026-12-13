package api

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"fzd/internal/battle"
	"fzd/internal/store"
)

func (h *battleHub) roomForPlayerLocked(playerID string) (*activeRoom, int) {
	matchID, ok := h.playerRoom[playerID]
	if !ok {
		return nil, -1
	}
	ar := h.rooms[matchID]
	if ar == nil {
		return nil, -1
	}
	for i, pid := range ar.players {
		if pid == playerID {
			return ar, i
		}
	}
	return nil, -1
}

func (h *Handler) resolveLoadoutTags(ctx context.Context, playerID string, cardIDs []string) ([]string, [][]string, error) {
	loadContent()
	if len(cardIDs) > 7 {
		return nil, nil, newBattleError(http.StatusBadRequest, "battle_invalid_loadout", "助战阵型最多只能放置 7 张卡牌")
	}
	if len(cardIDs) == 0 {
		return nil, nil, nil
	}
	owned, err := h.store.OwnedCardDefs(ctx, playerID)
	if err != nil {
		return nil, nil, err
	}
	seen := make(map[string]bool, len(cardIDs))
	cleanIDs := make([]string, 0, len(cardIDs))
	tags := make([][]string, 0, len(cardIDs))
	for _, id := range cardIDs {
		if id == "" || seen[id] {
			continue
		}
		def, ok := cardsByID[id]
		if !ok {
			return nil, nil, newBattleError(http.StatusBadRequest, "battle_invalid_loadout", "助战卡牌不存在")
		}
		if owned[id] <= 0 {
			return nil, nil, newBattleError(http.StatusBadRequest, "battle_invalid_loadout", "只能上阵已拥有的卡牌")
		}
		seen[id] = true
		cleanIDs = append(cleanIDs, id)
		cardTags := append([]string(nil), def.Tags...)
		cardTags = append(cardTags, battle.ClassForCard(id, def.Tags))
		tags = append(tags, cardTags)
	}
	return cleanIDs, tags, nil
}

func (h *Handler) battleLoadoutGet(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	ids, err := h.store.GetBattleLoadout(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	// 自动过滤已分解或对战消耗导致持有量归零的卡牌，确保阵型仅含图鉴已解锁卡牌。
	if len(ids) > 0 {
		if owned, err := h.store.OwnedCardDefs(r.Context(), p.ID); err == nil {
			filtered := make([]string, 0, len(ids))
			for _, id := range ids {
				if owned[id] > 0 {
					filtered = append(filtered, id)
				}
			}
			if len(filtered) != len(ids) {
				ids = filtered
				_ = h.store.SaveBattleLoadout(r.Context(), p.ID, ids)
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"cardIds": ids})
}

func (h *Handler) battleLoadoutPut(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var body struct {
		CardIDs []string `json:"cardIds"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "请求格式无效")
		return
	}
	cleanIDs, _, err := h.resolveLoadoutTags(r.Context(), p.ID, body.CardIDs)
	if err != nil {
		writeBattleError(w, err)
		return
	}
	if err := h.store.SaveBattleLoadout(r.Context(), p.ID, cleanIDs); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"cardIds": cleanIDs})
}

func (h *Handler) battleAugmentSelect(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var body struct {
		AugmentID string `json:"augmentId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.AugmentID == "" {
		writeError(w, http.StatusBadRequest, "bad_json", "请选择锦囊")
		return
	}
	hub := h.battleHub
	hub.mu.Lock()
	defer hub.mu.Unlock()
	ar, idx := hub.roomForPlayerLocked(p.ID)
	if ar == nil {
		writeError(w, http.StatusNotFound, "battle_not_in_room", "当前不在对局中")
		return
	}
	if err := ar.room.SelectAugment(idx, body.AugmentID, time.Now()); err != nil {
		writeError(w, http.StatusBadRequest, "battle_augment_error", err.Error())
		return
	}
	hub.broadcastRoomLocked(ar)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) battleAugmentReroll(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	hub := h.battleHub
	hub.mu.Lock()
	defer hub.mu.Unlock()
	ar, idx := hub.roomForPlayerLocked(p.ID)
	if ar == nil {
		writeError(w, http.StatusNotFound, "battle_not_in_room", "当前不在对局中")
		return
	}
	choices, err := ar.room.RerollAugment(idx)
	if err != nil {
		writeError(w, http.StatusBadRequest, "battle_augment_error", err.Error())
		return
	}
	hub.broadcastRoomLocked(ar)
	writeJSON(w, http.StatusOK, map[string]any{"choices": choices})
}

func (h *Handler) battleSkill(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var body struct {
		Skill string `json:"skill"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Skill == "" {
		writeError(w, http.StatusBadRequest, "bad_json", "请指定技能")
		return
	}
	hub := h.battleHub
	hub.mu.Lock()
	defer hub.mu.Unlock()
	ar, idx := hub.roomForPlayerLocked(p.ID)
	if ar == nil {
		writeError(w, http.StatusNotFound, "battle_not_in_room", "当前不在对局中")
		return
	}
	if err := ar.room.UseSkill(idx, body.Skill, time.Now()); err != nil {
		writeError(w, http.StatusBadRequest, "battle_skill_error", err.Error())
		return
	}
	hub.broadcastRoomLocked(ar)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) battleLeaderboard(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	now := time.Now()
	prevMonth := store.PrevMonthKey(now)
	_, _ = h.store.SettleMonthlyRewards(r.Context(), prevMonth, now)

	monthKey := r.URL.Query().Get("month")
	if monthKey == "" {
		monthKey = store.CurrentMonthKey(now)
	}
	view, err := h.store.GetMonthlyLeaderboard(r.Context(), monthKey, p.ID, 20)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, view)
}
