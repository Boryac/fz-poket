package api

import (
	"math/rand/v2"
	"testing"
	"time"

	"fzd/internal/battle"
)

func TestTftHubSnapshotClearsFinishedOrEliminated(t *testing.T) {
	bank := &battle.QuestionBank{}
	cat := []battle.TftCardDef{
		{ID: "c1", Name: "鱼丸", Rarity: "N", Cost: 1, Tags: []string{"food", "sanfang", "artisan"}},
		{ID: "c2", Name: "佛跳墙", Rarity: "R", Cost: 2, Tags: []string{"food", "elegance", "scholar"}},
		{ID: "c3", Name: "白塔", Rarity: "SR", Cost: 3, Tags: []string{"temple", "scenery", "guardian"}},
	}
	rng := rand.New(rand.NewPCG(1, 2))
	now := time.Now()
	lobby, err := battle.NewTftLobby("tft-snap-test", "free", []struct{ ID, Name string }{
		{ID: "p1", Name: "棋手甲"},
	}, cat, bank, rng, now)
	if err != nil {
		t.Fatal(err)
	}

	hub := &tftHub{
		clients:     map[string]*battleClient{},
		queues:      map[string][]*tftQueueEntry{},
		lobbies:     map[string]*battle.TftLobby{"tft-snap-test": lobby},
		playerLobby: map[string]string{"p1": "tft-snap-test"},
	}

	// While active, SnapshotFor returns kind: "lobby"
	snapActive := hub.SnapshotFor("p1")
	if snapActive["kind"] != "lobby" {
		t.Fatalf("expected active kind=lobby, got %v", snapActive["kind"])
	}

	// After surrender (eliminated), SnapshotFor must clear playerLobby and return kind: "idle"
	if _, _, err := lobby.Surrender(0, now.Add(time.Second)); err != nil {
		t.Fatal(err)
	}
	snapAfter := hub.SnapshotFor("p1")
	if snapAfter["kind"] != "idle" {
		t.Fatalf("expected post-surrender kind=idle, got %v", snapAfter["kind"])
	}
	if _, stillBound := hub.playerLobby["p1"]; stillBound {
		t.Fatalf("expected p1 to be unbound from playerLobby")
	}

	// Ensure broadcastLobbyLocked does not push events to unbound players
	ch := make(chan []byte, 4)
	hub.clients["p1"] = &battleClient{playerID: "p1", ch: ch}
	hub.broadcastLobbyLocked(lobby, now.Add(2*time.Second))
	if len(ch) != 0 {
		t.Fatalf("expected 0 broadcasts to unbound player p1, got %d", len(ch))
	}
}
