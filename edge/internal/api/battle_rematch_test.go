package api

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"
)

func addCardDef(t *testing.T, h *Handler, playerID, cardID, cardDefID string) {
	t.Helper()
	if _, err := h.store.DB.Exec(
		`INSERT INTO user_cards (id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled)
		 VALUES (?, ?, NULL, ?, 'poi-sanfang', 1, 'pack', 1, 1)`,
		cardID, playerID, cardDefID,
	); err != nil {
		t.Fatalf("insert card %s: %v", cardDefID, err)
	}
}

func TestCrossRarityHumanMatchingAndGhostPruning(t *testing.T) {
	h := newBattleTestHandler(t, &fakeEngine{})

	// Player 0: ghost (joins then detaches)
	c0, csrf0 := sessionFlow(t, h)
	id0 := playerIDForCookie(t, h, c0)
	addBattleCard(t, h, id0, "uc-ghost")
	_, detach0 := h.battleHub.Attach(id0)
	rr0 := do(t, h, "POST", "/api/v1/battle/queue", map[string]any{
		"characterId": "",
		"stake":       []map[string]any{{"cardDefId": "card-sr-01", "copies": 1}},
	}, c0, csrf0)
	if rr0.Code != http.StatusOK {
		t.Fatalf("ghost queue: %d %s", rr0.Code, rr0.Body.String())
	}
	detach0()

	// Player 1: SSR stake
	c1, csrf1 := sessionFlow(t, h)
	id1 := playerIDForCookie(t, h, c1)
	addCardDef(t, h, id1, "uc-ssr-1", "card-ssr-02")
	_, detach1 := h.battleHub.Attach(id1)
	defer detach1()

	rr1 := do(t, h, "POST", "/api/v1/battle/queue", map[string]any{
		"characterId": "",
		"stake":       []map[string]any{{"cardDefId": "card-ssr-02", "copies": 1}},
	}, c1, csrf1)
	if rr1.Code != http.StatusOK {
		t.Fatalf("p1 queue: %d %s", rr1.Code, rr1.Body.String())
	}

	// Player 1 should NOT match ghost 0
	h.battleHub.mu.Lock()
	roomsBefore := len(h.battleHub.rooms)
	h.battleHub.mu.Unlock()
	if roomsBefore != 0 {
		t.Fatalf("expected 0 rooms after ghost pruned, got %d", roomsBefore)
	}

	// Player 2: N stake (10 copies of card-n-01) -> should match Player 1 (SSR)!
	c2, csrf2 := sessionFlow(t, h)
	id2 := playerIDForCookie(t, h, c2)
	for i := 0; i < 10; i++ {
		addCardDef(t, h, id2, fmtCardID("uc-n", i), "card-n-01")
	}
	_, detach2 := h.battleHub.Attach(id2)
	defer detach2()

	rr2 := do(t, h, "POST", "/api/v1/battle/queue", map[string]any{
		"characterId": "",
		"stake":       []map[string]any{{"cardDefId": "card-n-01", "copies": 10}},
	}, c2, csrf2)
	if rr2.Code != http.StatusOK {
		t.Fatalf("p2 queue: %d %s", rr2.Code, rr2.Body.String())
	}

	h.battleHub.mu.Lock()
	roomCount := len(h.battleHub.rooms)
	m1 := h.battleHub.playerRoom[id1]
	m2 := h.battleHub.playerRoom[id2]
	h.battleHub.mu.Unlock()
	if roomCount != 1 || m1 == "" || m1 != m2 {
		t.Fatalf("expected SSR & N players to match in 1 room, rooms=%d m1=%s m2=%s", roomCount, m1, m2)
	}
}

func fmtCardID(prefix string, idx int) string {
	return prefix + "-" + string(rune('a'+idx))
}

func TestResultAckAndRematchFullLifecycle(t *testing.T) {
	h := newBattleTestHandler(t, &fakeEngine{})

	c1, csrf1 := sessionFlow(t, h)
	c2, csrf2 := sessionFlow(t, h)
	id1 := playerIDForCookie(t, h, c1)
	id2 := playerIDForCookie(t, h, c2)

	// Give each player 2 SR cards so both can rematch even if one loses 1 card
	addBattleCard(t, h, id1, "uc-rm-1a")
	addBattleCard(t, h, id1, "uc-rm-1b")
	addBattleCard(t, h, id2, "uc-rm-2a")
	addBattleCard(t, h, id2, "uc-rm-2b")

	_, d1 := h.battleHub.Attach(id1)
	defer d1()
	_, d2 := h.battleHub.Attach(id2)
	defer d2()

	payload := map[string]any{
		"characterId": "",
		"stake":       []map[string]any{{"cardDefId": "card-sr-01", "copies": 1}},
	}
	do(t, h, "POST", "/api/v1/battle/queue", payload, c1, csrf1)
	do(t, h, "POST", "/api/v1/battle/queue", payload, c2, csrf2)

	h.battleHub.mu.Lock()
	matchID := h.battleHub.playerRoom[id1]
	ar := h.battleHub.rooms[matchID]
	h.battleHub.mu.Unlock()
	if ar == nil {
		t.Fatal("expected match created")
	}

	// Mark 1 answered question so forfeit settles as normal forfeit (not 0-question cancel)
	h.battleHub.mu.Lock()
	ar.room.Players[0].TotalAnswered = 1
	h.battleHub.mu.Unlock()

	// Forfeit to settle immediately
	rrF := do(t, h, "POST", "/api/v1/battle/forfeit", map[string]any{"matchId": matchID}, c1, csrf1)
	if rrF.Code != http.StatusOK {
		t.Fatalf("forfeit: %d %s", rrF.Code, rrF.Body.String())
	}

	// Wait for async settlement
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		h.battleHub.mu.Lock()
		settled := ar.settled
		h.battleHub.mu.Unlock()
		if settled {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if !ar.settled {
		t.Fatal("match did not settle in time")
	}

	// Before ack: SnapshotFor returns room + result + rematch
	snap1 := h.battleHub.SnapshotFor(id1)
	if snap1["kind"] != "room" || snap1["result"] == nil || snap1["rematch"] == nil {
		b, _ := json.Marshal(snap1)
		t.Fatalf("expected room+result+rematch before ack, got %s", string(b))
	}

	// Rematch: P1 invites, P2 accepts -> stake phase -> both confirm -> new match!
	rrInv := do(t, h, "POST", "/api/v1/battle/rematch", map[string]any{"matchId": matchID, "action": "invite"}, c1, csrf1)
	if rrInv.Code != http.StatusOK {
		t.Fatalf("invite: %d %s", rrInv.Code, rrInv.Body.String())
	}
	rrAcc := do(t, h, "POST", "/api/v1/battle/rematch", map[string]any{"matchId": matchID, "action": "accept"}, c2, csrf2)
	if rrAcc.Code != http.StatusOK {
		t.Fatalf("accept: %d %s", rrAcc.Code, rrAcc.Body.String())
	}
	rrConf1 := do(t, h, "POST", "/api/v1/battle/rematch", map[string]any{
		"matchId": matchID, "action": "confirm",
		"stake": []map[string]any{{"cardDefId": "card-sr-01", "copies": 1}},
	}, c1, csrf1)
	if rrConf1.Code != http.StatusOK {
		t.Fatalf("confirm 1: %d %s", rrConf1.Code, rrConf1.Body.String())
	}
	rrConf2 := do(t, h, "POST", "/api/v1/battle/rematch", map[string]any{
		"matchId": matchID, "action": "confirm",
		"stake": []map[string]any{{"cardDefId": "card-sr-01", "copies": 1}},
	}, c2, csrf2)
	if rrConf2.Code != http.StatusOK {
		t.Fatalf("confirm 2: %d %s", rrConf2.Code, rrConf2.Body.String())
	}

	h.battleHub.mu.Lock()
	newMatch1 := h.battleHub.playerRoom[id1]
	newMatch2 := h.battleHub.playerRoom[id2]
	h.battleHub.mu.Unlock()
	if newMatch1 == "" || newMatch1 == matchID || newMatch1 != newMatch2 {
		t.Fatalf("expected new rematch room, old=%s new1=%s new2=%s", matchID, newMatch1, newMatch2)
	}

	// Forfeit new match and test ack -> SnapshotFor becomes idle
	do(t, h, "POST", "/api/v1/battle/forfeit", map[string]any{"matchId": newMatch1}, c1, csrf1)
	h.battleHub.mu.Lock()
	ar2 := h.battleHub.rooms[newMatch1]
	h.battleHub.mu.Unlock()
	for i := 0; i < 40; i++ {
		h.battleHub.mu.Lock()
		s := ar2 != nil && ar2.settled
		h.battleHub.mu.Unlock()
		if s {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	rrAck := do(t, h, "POST", "/api/v1/battle/result/ack", map[string]any{"matchId": newMatch1}, c1, csrf1)
	if rrAck.Code != http.StatusOK {
		t.Fatalf("ack: %d %s", rrAck.Code, rrAck.Body.String())
	}
	snapAfterAck := h.battleHub.SnapshotFor(id1)
	if snapAfterAck["kind"] != "idle" {
		t.Fatalf("expected idle after ack, got %v", snapAfterAck["kind"])
	}
}
