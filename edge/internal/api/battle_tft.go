package api

import (
	"context"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"net/http"
	"sync"
	"time"

	"fzd/internal/auth"
	"fzd/internal/battle"
	"fzd/internal/store"
)

const tftQueueBotFillTimeout = 25 * time.Second

type tftQueueEntry struct {
	playerID string
	name     string
	mode     string // free | bounty
	joinedAt time.Time
}

type tftHub struct {
	mu      sync.Mutex
	store   *store.Store
	bank    *battle.QuestionBank
	rng     *rand.Rand
	catalog []battle.TftCardDef

	clients     map[string]*battleClient
	queues      map[string][]*tftQueueEntry // free | bounty
	lobbies     map[string]*battle.TftLobby
	playerLobby map[string]string
}

func newTftHub(s *store.Store, bank *battle.QuestionBank) *tftHub {
	loadContent()
	cat := make([]battle.TftCardDef, 0, len(cardsByID))
	for _, c := range cardsByID {
		tags := append([]string(nil), c.Tags...)
		tags = append(tags, battle.ClassForCard(c.ID, c.Tags))
		cat = append(cat, battle.TftCardDef{
			ID:     c.ID,
			Name:   c.Name,
			Rarity: c.Rarity,
			Cost:   battle.CostForRarity(c.Rarity),
			Tags:   tags,
		})
	}
	h := &tftHub{
		store:       s,
		bank:        bank,
		rng:         rand.New(rand.NewPCG(uint64(time.Now().UnixNano()), uint64(time.Now().UnixNano()>>1))),
		catalog:     cat,
		clients:     map[string]*battleClient{},
		queues:      map[string][]*tftQueueEntry{},
		lobbies:     map[string]*battle.TftLobby{},
		playerLobby: map[string]string{},
	}
	go h.run()
	return h
}

func (h *tftHub) run() {
	ticker := time.NewTicker(400 * time.Millisecond)
	defer ticker.Stop()
	for now := range ticker.C {
		h.tick(now)
	}
}

func (h *tftHub) tick(now time.Time) {
	h.mu.Lock()
	defer h.mu.Unlock()

	// 1. Check queue timeouts to fill remaining seats with AI tacticians
	for mode, q := range h.queues {
		kept := q[:0]
		for _, e := range q {
			if h.clients[e.playerID] != nil {
				kept = append(kept, e)
			}
		}
		h.queues[mode] = kept
		if len(kept) >= battle.TftMaxPlayers || (len(kept) > 0 && now.Sub(kept[0].joinedAt) >= tftQueueBotFillTimeout) {
			take := len(kept)
			if take > battle.TftMaxPlayers {
				take = battle.TftMaxPlayers
			}
			batch := append([]*tftQueueEntry(nil), kept[:take]...)
			h.queues[mode] = kept[take:]
			h.startLobbyLocked(mode, batch, now)
		}
	}

	// 2. Tick active 8-player lobbies
	for id, l := range h.lobbies {
		if l.Finished {
			// Retain finished lobby briefly for reconnects, then clean up
			if now.Sub(l.Deadline) > 3*time.Minute {
				delete(h.lobbies, id)
				for _, s := range l.Seats {
					if s != nil && !s.IsBot && h.playerLobby[s.PlayerID] == id {
						delete(h.playerLobby, s.PlayerID)
					}
				}
			}
			continue
		}
		changed, elims, finished := l.Tick(now)
		for _, seatIdx := range elims {
			h.settleSeatReward(l, l.Seats[seatIdx])
		}
		if finished {
			for _, s := range l.Seats {
				if s != nil && !s.Eliminated {
					h.settleSeatReward(l, s)
				}
			}
			l.Deadline = now
		}
		if changed {
			h.broadcastLobbyLocked(l, now)
		}
	}
}

func (h *tftHub) settleSeatReward(l *battle.TftLobby, s *battle.TftSeat) {
	if s == nil || s.IsBot || !s.RewardSettled {
		return
	}
	if s.RewardDust > 0 {
		idem := fmt.Sprintf("tft:reward:%s:%s", l.ID, s.PlayerID)
		_ = h.store.CreditDustAtomic(context.Background(), s.PlayerID, s.RewardDust, "tft_"+l.Mode, l.ID, idem)
	}
	if s.RewardScore > 0 {
		mk := store.CurrentMonthKey(time.Now())
		_ = h.store.AddTftMonthlyScore(context.Background(), mk, s.PlayerID, s.RewardScore, s.Rank == 1)
	}
}

func (h *tftHub) startLobbyLocked(mode string, batch []*tftQueueEntry, now time.Time) {
	suffix, err := auth.NewPlayerID()
	if err != nil {
		return
	}
	lobbyID := "tft-" + suffix

	var humans []struct{ ID, Name string }
	for _, e := range batch {
		if mode == "bounty" {
			idem := fmt.Sprintf("tft:entry:%s:%s", lobbyID, e.playerID)
			if err := h.store.SpendDustAtomic(context.Background(), e.playerID, battle.TftBountyEntry, "tft_bounty_entry", lobbyID, idem); err != nil {
				h.sendToLocked(e.playerID, "error", map[string]any{"message": err.Error()})
				continue
			}
		}
		humans = append(humans, struct{ ID, Name string }{ID: e.playerID, Name: e.name})
	}
	if len(humans) == 0 {
		return
	}

	lobby, err := battle.NewTftLobby(lobbyID, mode, humans, h.catalog, h.bank, h.rng, now)
	if err != nil {
		for _, hm := range humans {
			if mode == "bounty" {
				_ = h.store.CreditDustAtomic(context.Background(), hm.ID, battle.TftBountyEntry, "tft_bounty_refund", lobbyID, "tft:refund:"+lobbyID+":"+hm.ID)
			}
			h.sendToLocked(hm.ID, "error", map[string]any{"message": err.Error()})
		}
		return
	}

	h.lobbies[lobbyID] = lobby
	for _, hm := range humans {
		h.playerLobby[hm.ID] = lobbyID
	}
	h.broadcastLobbyLocked(lobby, now)
}

func (h *tftHub) Attach(playerID string) (*battleClient, func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if old := h.clients[playerID]; old != nil {
		old.close()
	}
	client := &battleClient{playerID: playerID, ch: make(chan []byte, 64)}
	h.clients[playerID] = client
	return client, func() {
		h.mu.Lock()
		if h.clients[playerID] == client {
			delete(h.clients, playerID)
			h.removeFromQueueLocked(playerID)
		}
		client.close()
		h.mu.Unlock()
	}
}

func (h *tftHub) removeFromQueueLocked(playerID string) {
	for mode, q := range h.queues {
		next := q[:0]
		for _, e := range q {
			if e.playerID != playerID {
				next = append(next, e)
			}
		}
		h.queues[mode] = next
	}
}

func (h *tftHub) SnapshotFor(playerID string) map[string]any {
	h.mu.Lock()
	defer h.mu.Unlock()
	if lid, ok := h.playerLobby[playerID]; ok {
		if l := h.lobbies[lid]; l != nil {
			idx := l.SeatIndex(playerID)
			if l.Finished || (idx >= 0 && idx < len(l.Seats) && l.Seats[idx] != nil && l.Seats[idx].Eliminated) {
				delete(h.playerLobby, playerID)
				return map[string]any{"kind": "idle"}
			}
			return map[string]any{"kind": "lobby", "lobby": l.Snapshot(idx, time.Now())}
		}
		delete(h.playerLobby, playerID)
	}
	for mode, q := range h.queues {
		for _, e := range q {
			if e.playerID == playerID {
				return map[string]any{
					"kind": "queue",
					"queue": map[string]any{
						"inQueue": true,
						"mode":    mode,
						"count":   len(q),
						"since":   e.joinedAt.UnixMilli(),
					},
				}
			}
		}
	}
	return map[string]any{"kind": "idle"}
}

func (h *tftHub) broadcastLobbyLocked(l *battle.TftLobby, now time.Time) {
	for i, s := range l.Seats {
		if s == nil || s.IsBot {
			continue
		}
		if h.playerLobby[s.PlayerID] != l.ID {
			continue
		}
		h.sendToLocked(s.PlayerID, "lobby", l.Snapshot(i, now))
	}
}

func (h *tftHub) sendToLocked(playerID, eventType string, data any) {
	client := h.clients[playerID]
	if client == nil {
		return
	}
	payload, err := json.Marshal(map[string]any{"type": eventType, "data": data})
	if err != nil {
		return
	}
	select {
	case client.ch <- payload:
	default:
		client.close()
	}
}

// HTTP Handlers --------------------------------------------------------------

func (h *Handler) battleTftEvents(w http.ResponseWriter, r *http.Request) {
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

	client, detach := h.tftHub.Attach(p.ID)
	defer detach()

	snap, err := json.Marshal(map[string]any{"type": "snapshot", "data": h.tftHub.SnapshotFor(p.ID)})
	if err != nil {
		snap = []byte(`{"type":"snapshot","data":{"kind":"idle"}}`)
	}
	if _, err := w.Write([]byte("data: " + string(snap) + "\n\n")); err != nil {
		return
	}
	flusher.Flush()

	hb := time.NewTicker(15 * time.Second)
	defer hb.Stop()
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
		case <-hb.C:
			if _, err := w.Write([]byte(": ping\n\n")); err != nil {
				return
			}
			flusher.Flush()
		case <-r.Context().Done():
			return
		}
	}
}

func (h *Handler) battleTftQueue(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var req struct {
		Mode       string `json:"mode"` // free | bounty
		QuickStart bool   `json:"quickStart"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	if req.Mode != "bounty" {
		req.Mode = "free"
	}
	if req.Mode == "bounty" {
		total, err := h.store.TotalDust(r.Context(), p.ID)
		if err != nil || total < battle.TftBountyEntry {
			writeError(w, http.StatusConflict, "tft_insufficient_dust", fmt.Sprintf("赏金场需 %d 坊巷尘（当前 %d）", battle.TftBountyEntry, total))
			return
		}
	}
	name := p.DisplayName
	if name == "" {
		if acc, err := h.store.AccountByPlayer(r.Context(), p.ID); err == nil && acc.Username != "" {
			name = acc.Username
		} else {
			name = p.ID[:8]
		}
	}

	h.tftHub.mu.Lock()
	defer h.tftHub.mu.Unlock()
	if h.tftHub.clients[p.ID] == nil {
		writeError(w, http.StatusConflict, "tft_not_connected", "请先连接闽都之战服务")
		return
	}
	if lid, ok := h.tftHub.playerLobby[p.ID]; ok {
		if l := h.tftHub.lobbies[lid]; l != nil && !l.Finished {
			writeError(w, http.StatusConflict, "tft_in_match", "你已在闽都之战对局中")
			return
		}
		delete(h.tftHub.playerLobby, p.ID)
	}
	h.tftHub.removeFromQueueLocked(p.ID)
	entry := &tftQueueEntry{playerID: p.ID, name: name, mode: req.Mode, joinedAt: time.Now()}
	if req.QuickStart {
		h.tftHub.startLobbyLocked(req.Mode, []*tftQueueEntry{entry}, time.Now())
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "started": true})
		return
	}
	h.tftHub.queues[req.Mode] = append(h.tftHub.queues[req.Mode], entry)
	q := h.tftHub.queues[req.Mode]
	for _, item := range q {
		h.tftHub.sendToLocked(item.playerID, "queue", map[string]any{
			"inQueue": true,
			"mode":    req.Mode,
			"count":   len(q),
			"since":   item.joinedAt.UnixMilli(),
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "count": len(q)})
}

func (h *Handler) battleTftQueueDelete(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	h.tftHub.mu.Lock()
	h.tftHub.removeFromQueueLocked(p.ID)
	h.tftHub.sendToLocked(p.ID, "queue", map[string]any{"inQueue": false})
	h.tftHub.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) battleTftAction(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var req struct {
		MatchID    string `json:"matchId"`
		Action     string `json:"action"`
		OfferIndex int    `json:"offerIndex"`
		InstanceID string `json:"instanceId"`
		AugmentID  string `json:"augmentId"`
		QuestionID string `json:"questionId"`
		Option     int    `json:"option"`
		Skill      string `json:"skill"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "请求格式无效")
		return
	}

	h.tftHub.mu.Lock()
	defer h.tftHub.mu.Unlock()
	lid := req.MatchID
	if lid == "" {
		lid = h.tftHub.playerLobby[p.ID]
	}
	l := h.tftHub.lobbies[lid]
	if l == nil {
		writeError(w, http.StatusNotFound, "tft_not_found", "对局不存在")
		return
	}
	seatIdx := l.SeatIndex(p.ID)
	if seatIdx < 0 {
		writeError(w, http.StatusForbidden, "tft_not_in_lobby", "你不在该对局中")
		return
	}

	now := time.Now()
	var err error
	switch req.Action {
	case "buy":
		err = l.BuyOffer(seatIdx, req.OfferIndex)
	case "sell":
		err = l.SellUnit(seatIdx, req.InstanceID)
	case "reroll":
		err = l.RerollShop(seatIdx)
	case "level":
		err = l.BuyXP(seatIdx)
	case "toggle":
		err = l.ToggleUnit(seatIdx, req.InstanceID)
	case "ready":
		l.SetReady(seatIdx)
	case "augment":
		err = l.SelectAugment(seatIdx, req.AugmentID)
	case "rerollAugment":
		err = l.RerollAugment(seatIdx)
	case "answer":
		err = l.AnswerCombat(seatIdx, req.QuestionID, req.Option, now)
	case "skill":
		err = l.UseCombatSkill(seatIdx, req.Skill, now)
	case "surrender":
		elims, finished, sErr := l.Surrender(seatIdx, now)
		if sErr != nil {
			writeError(w, http.StatusBadRequest, "tft_action_error", sErr.Error())
			return
		}
		for _, idx := range elims {
			if idx >= 0 && idx < len(l.Seats) {
				h.tftHub.settleSeatReward(l, l.Seats[idx])
			}
		}
		if finished {
			for _, st := range l.Seats {
				if st != nil && !st.Eliminated {
					h.tftHub.settleSeatReward(l, st)
				}
			}
		}
		h.tftHub.broadcastLobbyLocked(l, now)
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
		return
	case "leave":
		delete(h.tftHub.playerLobby, p.ID)
		h.tftHub.sendToLocked(p.ID, "left", map[string]any{"ok": true})
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
		return
	default:
		writeError(w, http.StatusBadRequest, "bad_action", "未知操作")
		return
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, "tft_action_error", err.Error())
		return
	}
	h.tftHub.broadcastLobbyLocked(l, now)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
