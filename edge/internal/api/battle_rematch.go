package api

import (
	"context"
	"encoding/json"
	"math/rand/v2"
	"net/http"
	"time"

	"fzd/internal/battle"
)

const (
	rematchOpenWindow  = 20 * time.Second
	rematchStakeWindow = 10 * time.Second
)

type rematchState struct {
	phase         string // open | invited | stake | closed
	deadline      time.Time
	inviter       int // -1 when open
	reason        string
	confirmed     [2]*queueEntry
	botDecideAt   time.Time
	botWillAccept bool
}

func newRematchState(ar *activeRoom, now time.Time, rng *rand.Rand) *rematchState {
	_ = ar
	_ = rng
	return &rematchState{
		phase:    "open",
		deadline: now.Add(rematchOpenWindow),
		inviter:  -1,
	}
}

func (h *battleHub) rematchViewLocked(ar *activeRoom, you int, now time.Time) map[string]any {
	rm := ar.rematch
	if rm == nil {
		return nil
	}
	state := rm.phase
	if rm.phase == "invited" {
		if rm.inviter == you {
			state = "invitedByMe"
		} else {
			state = "invitedByOpponent"
		}
	}
	oppIdx := 1 - you
	isBot := battle.IsBotPlayerID(ar.players[oppIdx])
	oppName := ar.room.Players[oppIdx].Name

	prefill := make([]map[string]any, 0)
	if ar.entries[you] != nil {
		for _, c := range ar.entries[you].stake.Cards {
			prefill = append(prefill, map[string]any{"cardDefId": c.CardDefID, "copies": c.Copies})
		}
	}

	out := map[string]any{
		"matchId":      ar.room.ID,
		"state":        state,
		"deadline":     rm.deadline.UnixMilli(),
		"serverNow":    now.UnixMilli(),
		"opponent":     map[string]any{"name": oppName, "isBot": isBot},
		"prefillStake": prefill,
		"confirmed":    rm.confirmed[you] != nil,
	}
	if rm.reason != "" {
		out["closedReason"] = rm.reason
	}
	return out
}

func (h *battleHub) broadcastRematchLocked(ar *activeRoom, now time.Time) {
	if ar.rematch == nil {
		return
	}
	for i, pid := range ar.players {
		if battle.IsBotPlayerID(pid) || ar.acked[i] {
			continue
		}
		h.sendToLocked(pid, "rematch", h.rematchViewLocked(ar, i, now))
	}
}

func (h *battleHub) ackResultLocked(ar *activeRoom, playerID string, now time.Time) {
	idx := -1
	for i, id := range ar.players {
		if id == playerID {
			idx = i
			break
		}
	}
	if idx < 0 {
		return
	}
	ar.acked[idx] = true
	if ar.rematch != nil && ar.rematch.phase != "closed" {
		ar.rematch.phase = "closed"
		ar.rematch.reason = "left"
		h.broadcastRematchLocked(ar, now)
	}
}

func (h *battleHub) handleRematchDisconnectLocked(ar *activeRoom, playerID string, now time.Time) {
	if ar.rematch == nil || ar.rematch.phase == "closed" {
		return
	}
	ar.rematch.phase = "closed"
	ar.rematch.reason = "left"
	for i, id := range ar.players {
		if id == playerID {
			ar.acked[i] = true
			if h.playerRoom[id] == ar.room.ID {
				delete(h.playerRoom, id)
			}
		}
	}
	h.broadcastRematchLocked(ar, now)
}

func (h *battleHub) tickRematchLocked(ar *activeRoom, now time.Time) {
	rm := ar.rematch
	if rm == nil || rm.phase == "closed" {
		return
	}
	// AI auto-response during invited phase
	if rm.phase == "invited" && ar.bot != nil && !rm.botDecideAt.IsZero() && !now.Before(rm.botDecideAt) {
		rm.botDecideAt = time.Time{}
		if rm.botWillAccept {
			rm.phase = "stake"
			rm.deadline = now.Add(rematchStakeWindow)
		} else {
			rm.phase = "closed"
			rm.reason = "declined"
		}
		h.broadcastRematchLocked(ar, now)
		return
	}
	if !rm.deadline.IsZero() && !now.Before(rm.deadline) {
		rm.phase = "closed"
		rm.reason = "timeout"
		h.broadcastRematchLocked(ar, now)
	}
}

// AckResult marks a settled match as acknowledged so reconnects return idle instead of result.
func (h *battleHub) AckResult(playerID, matchID string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if matchID == "" {
		matchID = h.playerRoom[playerID]
	}
	if matchID != "" {
		if ar := h.rooms[matchID]; ar != nil && ar.settled {
			h.ackResultLocked(ar, playerID, time.Now())
		}
	}
	delete(h.playerRoom, playerID)
}

// Rematch handles invite / accept / decline / confirm actions on a settled room.
func (h *battleHub) Rematch(ctx context.Context, playerID, matchID, action string, stakeInput []battleStakeInput) error {
	now := time.Now()
	h.mu.Lock()
	if matchID == "" {
		matchID = h.playerRoom[playerID]
	}
	ar := h.rooms[matchID]
	if ar == nil || !ar.settled || ar.rematch == nil {
		h.mu.Unlock()
		return newBattleError(http.StatusNotFound, "rematch_unavailable", "再战窗口已关闭")
	}
	idx := -1
	for i, id := range ar.players {
		if id == playerID {
			idx = i
			break
		}
	}
	if idx < 0 {
		h.mu.Unlock()
		return newBattleError(http.StatusForbidden, "battle_not_player", "你不在该对局中")
	}
	rm := ar.rematch
	if rm.phase == "closed" {
		h.mu.Unlock()
		return newBattleError(http.StatusConflict, "rematch_closed", "再战已结束")
	}

	switch action {
	case "invite":
		if rm.phase == "open" {
			rm.phase = "invited"
			rm.inviter = idx
			if ar.bot != nil {
				delay := time.Duration(1+h.rng.IntN(5)) * time.Second
				rm.botDecideAt = now.Add(delay)
				rm.botWillAccept = h.rng.IntN(5) != 0 // ~80% accept
			}
			h.broadcastRematchLocked(ar, now)
			h.mu.Unlock()
			return nil
		}
		if rm.phase == "invited" && rm.inviter != idx {
			// Mutual invite -> immediately enter stake confirmation phase.
			rm.phase = "stake"
			rm.deadline = now.Add(rematchStakeWindow)
			h.broadcastRematchLocked(ar, now)
			h.mu.Unlock()
			return nil
		}
		h.mu.Unlock()
		return nil

	case "accept":
		if rm.phase != "invited" || rm.inviter == idx {
			h.mu.Unlock()
			return newBattleError(http.StatusConflict, "rematch_invalid_state", "当前无法接受再战")
		}
		rm.phase = "stake"
		rm.deadline = now.Add(rematchStakeWindow)
		h.broadcastRematchLocked(ar, now)
		h.mu.Unlock()
		return nil

	case "decline":
		rm.phase = "closed"
		rm.reason = "declined"
		h.broadcastRematchLocked(ar, now)
		h.mu.Unlock()
		return nil

	case "confirm":
		if rm.phase != "stake" {
			h.mu.Unlock()
			return newBattleError(http.StatusConflict, "rematch_invalid_state", "当前不在赌注确认阶段")
		}
		prev := ar.entries[idx]
		charID := ""
		var loadoutIDs []string
		var loadoutTags [][]string
		if prev != nil {
			charID = prev.characterID
			loadoutIDs = prev.loadoutCardIDs
			loadoutTags = prev.loadoutTags
		}
		h.mu.Unlock()

		cfg, err := h.Config(ctx)
		if err != nil {
			return err
		}
		entry, err := h.buildQueueEntry(ctx, cfg, playerID, charID, stakeInput, loadoutIDs, loadoutTags)
		if err != nil {
			h.mu.Lock()
			if ar.rematch != nil && ar.rematch.phase == "stake" {
				ar.rematch.phase = "closed"
				ar.rematch.reason = "invalid_stake"
				h.broadcastRematchLocked(ar, time.Now())
			}
			h.mu.Unlock()
			return err
		}

		h.mu.Lock()
		if ar.rematch == nil || ar.rematch.phase != "stake" {
			h.mu.Unlock()
			return newBattleError(http.StatusConflict, "rematch_closed", "再战已取消或超时")
		}
		rm.confirmed[idx] = entry
		if ar.bot != nil {
			rm.phase = "closed"
			ar.acked[idx] = true
			delete(h.playerRoom, playerID)
			h.inFlight[playerID] = true
			h.mu.Unlock()
			go h.startBotMatch(context.Background(), entry)
			return nil
		}
		if rm.confirmed[0] != nil && rm.confirmed[1] != nil {
			e0, e1 := rm.confirmed[0], rm.confirmed[1]
			rm.phase = "closed"
			ar.acked = [2]bool{true, true}
			delete(h.playerRoom, ar.players[0])
			delete(h.playerRoom, ar.players[1])
			h.inFlight[e0.playerID] = true
			h.inFlight[e1.playerID] = true
			h.mu.Unlock()
			if err := h.startMatch(ctx, cfg, e0, e1); err != nil {
				h.mu.Lock()
				delete(h.inFlight, e0.playerID)
				delete(h.inFlight, e1.playerID)
				h.sendToLocked(e0.playerID, "error", map[string]any{"code": "battle_match_failed", "message": err.Error()})
				h.sendToLocked(e1.playerID, "error", map[string]any{"code": "battle_match_failed", "message": err.Error()})
				h.mu.Unlock()
				return err
			}
			return nil
		}
		h.broadcastRematchLocked(ar, time.Now())
		h.mu.Unlock()
		return nil

	default:
		h.mu.Unlock()
		return newBattleError(http.StatusBadRequest, "bad_request", "无效的再战操作")
	}
}

func (h *Handler) battleRematch(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var req struct {
		MatchID string             `json:"matchId"`
		Action  string             `json:"action"`
		Stake   []battleStakeInput `json:"stake"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "请求格式不正确")
		return
	}
	if err := h.battleHub.Rematch(r.Context(), p.ID, req.MatchID, req.Action, req.Stake); err != nil {
		writeBattleError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) battleResultAck(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var req struct {
		MatchID string `json:"matchId"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	h.battleHub.AckResult(p.ID, req.MatchID)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
