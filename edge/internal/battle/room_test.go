package battle

import (
	"math/rand/v2"
	"testing"
	"time"
)

func testBank(t *testing.T) *QuestionBank {
	t.Helper()
	bank, err := LoadQuestionBank()
	if err != nil {
		t.Fatalf("load question bank: %v", err)
	}
	return bank
}

func testRules() RuleSet {
	return RuleSet{
		QuestionSeconds:    15,
		QuestionsPerPlayer: 2,
		MaxRounds:          2,
		PreferredPercent:   60,
		Reveal:             0,
		RoundBreak:         0,
		MatchStart:         0,
	}
}

func testPlayers() [2]*Player {
	return [2]*Player{
		{ID: "p1", Name: "甲", CharacterID: "rongrong", CharacterName: "榕榕", Category: "history", CategoryLabel: "历史", Stake: Stake{Rarity: "SR", Copies: 1, Draws: 1}},
		{ID: "p2", Name: "乙", CharacterID: "yuwan", CharacterName: "鱼丸", Category: "food", CategoryLabel: "美食", Stake: Stake{Rarity: "SR", Copies: 1, Draws: 1}},
	}
}

func newTestRoom(t *testing.T) *Room {
	t.Helper()
	room, err := NewRoom("m1", testRules(), testBank(t), testPlayers(), 0, rand.New(rand.NewPCG(1, 2)), time.Unix(1000, 0), nil)
	if err != nil {
		t.Fatalf("new room: %v", err)
	}
	return room
}

func answerCurrent(t *testing.T, room *Room, now time.Time, correct bool) {
	t.Helper()
	if room.Phase != PhaseQuestion || room.Current == nil {
		t.Fatalf("expected question, got phase %s", room.Phase)
	}
	q := room.Current
	playerIndex := q.Turn
	option := q.Question.Answer
	if !correct {
		option = (option + 1) % 4
	}
	if err := room.Answer(playerIndex, q.Question.ID, option, now); err != nil {
		t.Fatalf("answer: %v", err)
	}
}

func TestRoomAlternatesTurnsAndScoresCorrectAnswers(t *testing.T) {
	room := newTestRoom(t)
	now := time.Unix(1000, 0)
	if !room.Tick(now) || room.Phase != PhaseQuestion {
		t.Fatalf("expected first question, got %s", room.Phase)
	}
	if room.Current.Turn != 0 {
		t.Fatalf("first turn = %d, want 0", room.Current.Turn)
	}
	for i := 0; i < 4; i++ {
		if room.Phase != PhaseQuestion {
			t.Fatalf("question %d: phase %s", i, room.Phase)
		}
		answerCurrent(t, room, now, true)
		if room.Phase != PhaseReveal {
			t.Fatalf("question %d: expected reveal, got %s", i, room.Phase)
		}
		room.Tick(now.Add(time.Millisecond))
	}
	if room.Phase != PhaseRoundEnd {
		t.Fatalf("expected round end, got %s", room.Phase)
	}
	if room.Players[0].Score != 20 || room.Players[1].Score != 20 {
		t.Fatalf("scores = %d:%d, want 20:20", room.Players[0].Score, room.Players[1].Score)
	}
	if room.Winner != nil {
		t.Fatal("tie round must not have a winner")
	}
}

func TestRoomDecidesRoundByScoreGap(t *testing.T) {
	room := newTestRoom(t)
	now := time.Unix(1000, 0)
	room.Tick(now)
	for i := 0; i < 4; i++ {
		// Player 0 answers correctly, player 1 answers wrong.
		answerCurrent(t, room, now, room.Current.Turn == 0)
		room.Tick(now.Add(time.Millisecond))
	}
	if room.Phase != PhaseRoundEnd || room.Winner == nil || *room.Winner != 0 {
		t.Fatalf("expected player 0 winner, phase=%s winner=%v", room.Phase, room.Winner)
	}
	if room.RoundScores[0].Scores != [2]int{20, 0} {
		t.Fatalf("round scores = %v", room.RoundScores[0].Scores)
	}
}

func TestTimeoutCountsAsWrongAndAdvances(t *testing.T) {
	room := newTestRoom(t)
	now := time.Unix(1000, 0)
	room.Tick(now)
	room.Tick(now.Add(16 * time.Second))
	if room.Phase != PhaseReveal {
		t.Fatalf("timeout should reveal, got %s", room.Phase)
	}
	if room.Players[0].Answered != 1 || room.Players[0].Score != 0 {
		t.Fatalf("timeout score/answered = %d/%d", room.Players[0].Score, room.Players[0].Answered)
	}
}

func TestTieStartsNextRoundAndThirdTieDraws(t *testing.T) {
	rules := testRules()
	rules.MaxRounds = 2
	room, err := NewRoom("m1", rules, testBank(t), testPlayers(), 0, rand.New(rand.NewPCG(3, 4)), time.Unix(1000, 0), nil)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Unix(1000, 0)
	room.Tick(now)
	for round := 1; round <= 2; round++ {
		for i := 0; i < 4; i++ {
			answerCurrent(t, room, now, true)
			room.Tick(now.Add(time.Millisecond))
		}
		if room.Phase != PhaseRoundEnd {
			t.Fatalf("round %d phase = %s", round, room.Phase)
		}
		room.Tick(now.Add(time.Second))
		if round < 2 {
			room.Tick(now.Add(2 * time.Second))
		}
	}
	if !room.Finished || room.EndReason != "draw" || room.Winner != nil {
		t.Fatalf("expected draw after max rounds, got finished=%v reason=%s winner=%v", room.Finished, room.EndReason, room.Winner)
	}
}

func TestCancelForfeitBeforeAnyAnswer(t *testing.T) {
	room := newTestRoom(t)
	room.Forfeit(0, time.Unix(1000, 0))
	if !room.Finished || room.EndReason != "cancel" || room.Winner != nil {
		t.Fatalf("expected cancel, got finished=%v reason=%s winner=%v", room.Finished, room.EndReason, room.Winner)
	}
}

func TestForfeitAfterAnswerAwardsOpponent(t *testing.T) {
	room := newTestRoom(t)
	now := time.Unix(1000, 0)
	room.Tick(now)
	answerCurrent(t, room, now, true)
	room.Forfeit(0, now.Add(time.Second))
	if !room.Finished || room.Winner == nil || *room.Winner != 1 || room.EndReason != "forfeit" {
		t.Fatalf("expected player 1 forfeit win, got winner=%v reason=%s", room.Winner, room.EndReason)
	}
}

func TestSnapshotDoesNotExposeAnswer(t *testing.T) {
	room := newTestRoom(t)
	now := time.Unix(1000, 0)
	room.Tick(now)
	snap := room.Snapshot(0, now)
	if snap.Current == nil {
		t.Fatal("snapshot missing current question")
	}
	// QuestionView has no answer field; ensure the public shape has four options
	// and the selected/correct values stay nil before an answer.
	if len(snap.Current.Options) != 4 || snap.Current.Selected != nil || snap.Current.Correct != nil {
		t.Fatalf("unexpected public question: %+v", snap.Current)
	}
}

// P1-9：加赛轮开题失败必须显式结束，不静默复用上一轮题目，也不破坏上一轮状态。
func TestRoundEndStartRoundFailureFinishesExplicitly(t *testing.T) {
	// 空题库：加赛轮开题必然失败（Draw 报错），验证显式结束而非静默复用。
	bank := &QuestionBank{byCategory: map[string][]Question{}, all: []Question{}}
	rules := RuleSet{
		QuestionSeconds:    15,
		QuestionsPerPlayer: 10,
		MaxRounds:          3,
		PreferredPercent:   60,
	}
	room := &Room{
		ID:          "m-fail",
		Rules:       rules,
		Bank:        bank,
		Players:     testPlayers(),
		Rng:         rand.New(rand.NewPCG(1, 2)),
		Phase:       PhaseRoundEnd,
		Round:       1,
		First:       0,
		Index:       0,
		NextAt:      time.Unix(1000, 0),
		RoundScores: []RoundResult{{Round: 1, Scores: [2]int{0, 0}}},
		used:        map[string]bool{},
	}

	room.Tick(time.Unix(2000, 0))

	if !room.Finished {
		t.Fatal("加赛轮开题失败必须显式结束对局")
	}
	if room.EndReason != "question_error" {
		t.Fatalf("EndReason = %q, want question_error", room.EndReason)
	}
	if room.LastError == "" {
		t.Fatal("LastError 必须记录失败原因")
	}
	// 抽题先行：失败不改动轮次/比分，不静默复用上一轮题目。
	if room.Round != 1 || room.Players[0].Score != 0 {
		t.Fatalf("startRound 失败不应破坏上一轮状态: round=%d score=%d", room.Round, room.Players[0].Score)
	}
}

// P1-17：同一局内跨轮不重复（used 集合跨轮持久）。
func TestRoomQuestionsDoNotRepeatAcrossRounds(t *testing.T) {
	q := func(id string) Question {
		return Question{ID: id, Category: "history", Options: []string{"a", "b", "c", "d"}, Answer: 0}
	}
	bank := &QuestionBank{
		byCategory: map[string][]Question{
			"history": {q("q1"), q("q2")},
			"food":    {q("q3"), q("q4")},
		},
		all: []Question{q("q1"), q("q2"), q("q3"), q("q4")},
	}
	rules := RuleSet{QuestionSeconds: 15, QuestionsPerPlayer: 1, MaxRounds: 3, PreferredPercent: 60}
	rng := rand.New(rand.NewPCG(7, 9))
	room, err := NewRoom("m-dup", rules, bank, testPlayers(), 0, rng, time.Unix(1000, 0), nil)
	if err != nil {
		t.Fatal(err)
	}
	round1 := map[string]bool{}
	for _, qs := range room.Questions {
		round1[qs.Question.ID] = true
	}
	// 推进到轮末并触发加赛轮。
	room.Phase = PhaseRoundEnd
	room.Round = 1
	room.NextAt = time.Unix(1000, 0)
	room.RoundScores = []RoundResult{{Round: 1, Scores: [2]int{0, 0}}}

	room.Tick(time.Unix(2000, 0))
	if room.Phase != PhaseRoundStart {
		t.Fatalf("加赛轮未开始，phase = %s", room.Phase)
	}
	for _, qs := range room.Questions {
		if round1[qs.Question.ID] {
			t.Fatalf("加赛轮复用了上一轮题目 %s", qs.Question.ID)
		}
	}
}

// P1-17：跨局优先抽未用题，题库耗尽后才允许重复（Draw 不报错）。
func TestDrawReusesWhenExhausted(t *testing.T) {
	q := Question{ID: "q1", Category: "history", Options: []string{"a", "b", "c", "d"}, Answer: 0}
	bank := &QuestionBank{
		byCategory: map[string][]Question{"history": {q}},
		all:        []Question{q},
	}
	used := map[string]bool{"q1": true}
	got, err := bank.Draw("history", 60, used, rand.New(rand.NewPCG(1, 2)))
	if err != nil {
		t.Fatalf("题库耗尽应允许重复，不报错: %v", err)
	}
	if got.ID != "q1" {
		t.Fatalf("题库耗尽后应复用可用题，got %s", got.ID)
	}
}
