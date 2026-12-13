package battle

import (
	"math/rand/v2"
	"testing"
	"time"
)

func TestDualAxisSynergiesAndCombos(t *testing.T) {
	// 1. 6-piece prismatic Origin ("food") + 2-piece Origin ("sanfang") -> triggers combo_fangxiang_food
	tags6 := [][]string{
		{"food", "sanfang", "artisan"},
		{"food", "sanfang", "artisan"},
		{"food", "scholar"},
		{"food", "guardian"},
		{"food", "merchant"},
		{"food", "oracle"},
	}
	prof := EvaluateSynergies(tags6, nil)
	if prof.Levels["food"] != 6 {
		t.Fatalf("expected food level 6 prismatic, got %d", prof.Levels["food"])
	}
	if prof.WrongForgives != 4 { // 3 from food-6 + 1 from combo_fangxiang_food
		t.Fatalf("expected 4 wrong forgives, got %d", prof.WrongForgives)
	}
	if !prof.Combos["combo_fangxiang_food"] {
		t.Fatalf("expected combo_fangxiang_food active")
	}
	if prof.Levels["artisan"] != 2 || prof.BreakCharges < 1 {
		t.Fatalf("expected artisan-2 active with >=1 break charge, got lvl=%d break=%d", prof.Levels["artisan"], prof.BreakCharges)
	}

	// 2. 拼多多 (4+ active traits)
	pinduoduo := [][]string{
		{"food", "scholar"},
		{"food", "scholar"},
		{"temple", "guardian"},
		{"temple", "guardian"},
	}
	pdProf := EvaluateSynergies(pinduoduo, nil)
	if !pdProf.Combos["combo_pinduoduo"] {
		t.Fatalf("expected combo_pinduoduo active when 4 traits active")
	}
	if pdProf.SabotageCharges < 1 {
		t.Fatalf("expected >=1 sabotage charge from combo_pinduoduo")
	}

	// 3. 独狼 (5 cards, <= 1 active trait)
	loneWolf := [][]string{
		{"food", "scholar"},
		{"temple", "artisan"},
		{"elegance", "guardian"},
		{"heroes", "merchant"},
		{"scenery", "oracle"},
	}
	lwProf := EvaluateSynergies(loneWolf, nil)
	if !lwProf.Combos["combo_lone_wolf"] {
		t.Fatalf("expected combo_lone_wolf active on 5-card 0-synergy board")
	}
	if lwProf.WagerCharges < 1 || lwProf.BreakCharges < 1 {
		t.Fatalf("expected lone wolf break+wager bonus")
	}
}

func TestWagerSabotageAndTempleReflect(t *testing.T) {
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

	rng := rand.New(rand.NewPCG(1, 2))
	p0 := &Player{ID: "p0", Name: "A", Category: "folk", LoadoutTags: [][]string{{"heroes", "artisan"}, {"heroes", "artisan"}}}
	// P1 has temple-4 -> reflects sabotage with +3 score!
	p1 := &Player{ID: "p1", Name: "B", Category: "folk", LoadoutTags: [][]string{{"temple"}, {"temple"}, {"temple"}, {"temple"}}}

	now := time.Now()
	room, err := NewRoom("r-test", RuleSet{
		QuestionSeconds:    15,
		QuestionsPerPlayer: 2,
		MaxRounds:          1,
		Reveal:             time.Second,
		MatchStart:         time.Millisecond,
		AugmentSeconds:     0,
	}, bank, [2]*Player{p0, p1}, 0, rng, now, nil)
	if err != nil {
		t.Fatal(err)
	}
	room.Tick(now.Add(10 * time.Millisecond))

	// P0 uses wager and sabotage on turn 0
	if err := room.UseSkill(0, "wager", now.Add(20*time.Millisecond)); err != nil {
		t.Fatalf("wager skill: %v", err)
	}
	if err := room.UseSkill(0, "sabotage", now.Add(20*time.Millisecond)); err != nil {
		t.Fatalf("sabotage skill: %v", err)
	}
	if !p1.PendingSabotage {
		t.Fatal("expected p1.PendingSabotage true")
	}

	// P0 answers q1 correctly -> wager *1.6 (>=16 pts)
	if err := room.Answer(0, room.Current.Question.ID, room.Current.Question.Answer, now.Add(30*time.Millisecond)); err != nil {
		t.Fatalf("answer: %v", err)
	}
	if p0.Score < 16 {
		t.Fatalf("expected wagered correct score >=16, got %d", p0.Score)
	}

	// Advance to P1's turn -> temple-4 blocks sabotage & reflects +3!
	room.Tick(now.Add(2 * time.Second))
	if room.Current.Sabotaged {
		t.Fatal("expected temple-4 shield to block sabotage")
	}
	if p1.Score != 3 {
		t.Fatalf("expected temple-4 reflect +3 score, got %d", p1.Score)
	}
}
