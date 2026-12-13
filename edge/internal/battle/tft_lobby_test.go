package battle

import (
	"math/rand/v2"
	"testing"
	"time"
)

func TestTftLobbyShopMergeLevelAndSimulation(t *testing.T) {
	bank := &QuestionBank{
		all: []Question{
			{ID: "q1", Category: "folk", Stem: "Q1", Options: []string{"A", "B", "C", "D"}, Answer: 0},
			{ID: "q2", Category: "folk", Stem: "Q2", Options: []string{"A", "B", "C", "D"}, Answer: 1},
			{ID: "q3", Category: "folk", Stem: "Q3", Options: []string{"A", "B", "C", "D"}, Answer: 2},
			{ID: "q4", Category: "folk", Stem: "Q4", Options: []string{"A", "B", "C", "D"}, Answer: 3},
		},
		byCategory: map[string][]Question{},
	}
	bank.byCategory["folk"] = bank.all

	cat := []TftCardDef{
		{ID: "c1", Name: "荔枝肉", Rarity: "N", Cost: 1, Tags: []string{"food", "sanfang", "artisan"}},
		{ID: "c2", Name: "佛跳墙", Rarity: "R", Cost: 2, Tags: []string{"food", "elegance", "scholar"}},
		{ID: "c3", Name: "白塔", Rarity: "SR", Cost: 3, Tags: []string{"temple", "scenery", "guardian"}},
	}

	rng := rand.New(rand.NewPCG(7, 9))
	now := time.Now()
	lobby, err := NewTftLobby("tft-test", "bounty", []struct{ ID, Name string }{
		{ID: "human-1", Name: "玩家一"},
	}, cat, bank, rng, now)
	if err != nil {
		t.Fatal(err)
	}

	// Stage 1 starts in augment phase
	if lobby.Phase != "augment" {
		t.Fatalf("expected stage 1 augment phase, got %s", lobby.Phase)
	}
	if err := lobby.SelectAugment(0, lobby.Seats[0].PendingAugChoices[0].ID); err != nil {
		t.Fatalf("select augment: %v", err)
	}
	// Advance time so bots pick augments and enter prep
	lobby.Tick(now.Add(2 * time.Second))
	if lobby.Phase != "prep" {
		t.Fatalf("expected prep phase after augments, got %s", lobby.Phase)
	}

	// Test BuyXP (4 gold -> +4 XP -> Level 4!)
	if err := lobby.BuyXP(0); err != nil {
		t.Fatalf("buy xp: %v", err)
	}
	if lobby.Seats[0].Level != 4 {
		t.Fatalf("expected level 4 after 4 XP, got %d", lobby.Seats[0].Level)
	}

	// Test 3-copy auto-merge into 2-star
	s0 := lobby.Seats[0]
	s0.Gold = 20
	s0.Shop = []*TftShopOffer{
		{CardDefID: "c1", Name: "荔枝肉", Rarity: "N", Cost: 1, Tags: []string{"food", "sanfang", "artisan"}},
		{CardDefID: "c1", Name: "荔枝肉", Rarity: "N", Cost: 1, Tags: []string{"food", "sanfang", "artisan"}},
		{CardDefID: "c1", Name: "荔枝肉", Rarity: "N", Cost: 1, Tags: []string{"food", "sanfang", "artisan"}},
		{CardDefID: "c2", Name: "佛跳墙", Rarity: "R", Cost: 2, Tags: []string{"food", "elegance", "scholar"}},
		{CardDefID: "c3", Name: "白塔", Rarity: "SR", Cost: 3, Tags: []string{"temple", "scenery", "guardian"}},
	}
	for i := 0; i < 3; i++ {
		if err := lobby.BuyOffer(0, i); err != nil {
			t.Fatalf("buy offer %d: %v", i, err)
		}
	}
	found2Star := false
	for _, u := range s0.Board {
		if u.CardDefID == "c1" && u.Star == 2 {
			found2Star = true
		}
	}
	if !found2Star {
		t.Fatalf("expected 3 identical c1 to auto-merge into 2-star on board")
	}

	// Ready up -> enters combat with 4 pairwise 1v1 matches
	lobby.SetReady(0)
	lobby.Tick(now.Add(5 * time.Second))
	if lobby.Phase != "combat" || len(lobby.Pairs) != 4 {
		t.Fatalf("expected combat with 4 pairs, got phase=%s pairs=%d", lobby.Phase, len(lobby.Pairs))
	}
}
