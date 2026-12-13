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

func TestTftLobbySurrender(t *testing.T) {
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
	rng := rand.New(rand.NewPCG(11, 22))
	now := time.Now()
	lobby, err := NewTftLobby("tft-surrender", "bounty", []struct{ ID, Name string }{{ID: "p1", Name: "棋手甲"}}, cat, bank, rng, now)
	if err != nil {
		t.Fatal(err)
	}
	if err := lobby.SelectAugment(0, lobby.Seats[0].PendingAugChoices[0].ID); err != nil {
		t.Fatalf("select augment: %v", err)
	}
	lobby.Tick(now.Add(2 * time.Second))

	// Enter combat
	lobby.SetReady(0)
	lobby.Tick(now.Add(5 * time.Second))
	if lobby.Phase != "combat" {
		t.Fatalf("expected combat phase, got %s", lobby.Phase)
	}

	// Surrender seat 0 during combat
	elims, finished, err := lobby.Surrender(0, now.Add(6*time.Second))
	if err != nil {
		t.Fatalf("surrender seat 0: %v", err)
	}
	if finished {
		t.Fatalf("expected match to continue with 7 players alive")
	}
	if len(elims) != 1 || elims[0] != 0 {
		t.Fatalf("expected elims=[0], got %v", elims)
	}
	if !lobby.Seats[0].Eliminated || lobby.Seats[0].Rank != 8 || lobby.Seats[0].HP != 0 {
		t.Fatalf("unexpected seat 0 state: eliminated=%v rank=%d hp=%d", lobby.Seats[0].Eliminated, lobby.Seats[0].Rank, lobby.Seats[0].HP)
	}

	// Double surrender fails
	if _, _, err := lobby.Surrender(0, now.Add(7*time.Second)); err == nil {
		t.Fatalf("expected error on double surrender")
	}

	// Surrender seats 1..6 -> seat 6 triggers finished and seat 7 gets Rank 1
	for i := 1; i <= 6; i++ {
		_, fin, err := lobby.Surrender(i, now.Add(time.Duration(7+i)*time.Second))
		if err != nil {
			t.Fatalf("surrender seat %d: %v", i, err)
		}
		if i < 6 && fin {
			t.Fatalf("unexpected finish at seat %d", i)
		}
		if i == 6 && !fin {
			t.Fatalf("expected finish when 1 player remains")
		}
	}
	if !lobby.Finished || lobby.Phase != "finished" || lobby.Seats[7].Rank != 1 || lobby.Seats[7].RewardDust != 180 {
		t.Fatalf("expected seat 7 rank 1 with 180 bounty dust, got finished=%v phase=%s rank=%d dust=%d", lobby.Finished, lobby.Phase, lobby.Seats[7].Rank, lobby.Seats[7].RewardDust)
	}
}

func TestTftStarAndRarityCombatPower(t *testing.T) {
	if got := TftUnitPower("N", 1); got != 10 {
		t.Fatalf("expected N 1-star power=10, got %d", got)
	}
	if got := TftUnitPower("UR", 3); got != 192 {
		t.Fatalf("expected UR 3-star power=192, got %d", got)
	}

	bank := &QuestionBank{
		all:        []Question{{ID: "q1", Category: "folk", Stem: "Q1", Options: []string{"A", "B", "C", "D"}, Answer: 0}},
		byCategory: map[string][]Question{},
	}
	bank.byCategory["folk"] = bank.all
	cat := []TftCardDef{
		{ID: "c-ur", Name: "船政军舰", Rarity: "UR", Cost: 4, Tags: []string{"heroes", "minriver", "oracle"}},
	}
	lobby, err := NewTftLobby("tft-power", "free", []struct{ ID, Name string }{{ID: "p1", Name: "甲"}}, cat, bank, rand.New(rand.NewPCG(3, 4)), time.Now())
	if err != nil {
		t.Fatal(err)
	}
	seat := lobby.Seats[0]
	seat.Board = []*TftUnit{
		{InstanceID: "u1", CardDefID: "c-ur", Name: "船政军舰", Rarity: "UR", Cost: 4, Star: 3, Power: TftUnitPower("UR", 3), Tags: []string{"heroes", "minriver", "oracle"}},
	}
	lobby.recomputeSeatSynergy(seat)
	if seat.BoardPower != 192 {
		t.Fatalf("expected seat BoardPower=192, got %d", seat.BoardPower)
	}
	cp := lobby.buildCombatPlayer(seat, false)
	if cp.Score < 18 {
		t.Fatalf("expected 3-star UR opening score >= 18, got %d", cp.Score)
	}
	if cp.WrongForgives < 1 || cp.NegativeShields < 1 || cp.Synergy.CritChance < 0.4 {
		t.Fatalf("expected 3-star UR passives (forgives=%d shields=%d crit=%.2f)", cp.WrongForgives, cp.NegativeShields, cp.Synergy.CritChance)
	}
}
