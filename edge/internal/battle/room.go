package battle

import (
	"fmt"
	"math/rand/v2"
	"time"
)

// Phase is the public room state machine phase.
type Phase string

const (
	PhaseRoundStart Phase = "roundStart"
	PhaseQuestion   Phase = "question"
	PhaseReveal     Phase = "reveal"
	PhaseRoundEnd   Phase = "roundEnd"
	PhaseMatchEnd   Phase = "matchEnd"
)

// RuleSet is the subset of the engine config that drives a room.
type RuleSet struct {
	QuestionSeconds    int
	QuestionsPerPlayer int
	MaxRounds          int
	PreferredPercent   int
	Reveal             time.Duration
	RoundBreak         time.Duration
	MatchStart         time.Duration
}

// StakeCard is a card definition + number of copies in a wager.
type StakeCard struct {
	CardDefID string `json:"cardDefId"`
	Copies    int    `json:"copies"`
}

// Stake is a validated wager.
type Stake struct {
	Cards  []StakeCard `json:"cards"`
	Rarity string      `json:"rarity"`
	Copies int         `json:"copies"`
	Draws  int         `json:"draws"`
}

// Player is the immutable identity plus mutable per-round score.
type Player struct {
	ID            string
	Name          string
	CharacterID   string
	CharacterName string
	Category      string
	CategoryLabel string
	Stake         Stake
	Score         int
	Answered      int
	TotalAnswered int
}

// QuestionState carries the secret answer while a round is in progress.
type QuestionState struct {
	Question Question
	Index    int
	Turn     int
	Selected *int
	Correct  *bool
	deadline time.Time
}

// RoundResult is the final score of one round.
type RoundResult struct {
	Round  int    `json:"round"`
	Scores [2]int `json:"scores"`
}

// Room is a single authoritative battle room. All methods must be called by
// one goroutine (the manager) or under a manager lock.
type Room struct {
	ID      string
	Rules   RuleSet
	Bank    *QuestionBank
	Players [2]*Player
	Rng     *rand.Rand

	Phase     Phase
	Round     int
	First     int
	Index     int
	Questions []QuestionState
	Current   *QuestionState
	Deadline  time.Time
	NextAt    time.Time

	RoundScores []RoundResult
	Winner      *int
	EndReason   string
	Finished    bool
	// LastError 记录加赛轮开题失败等显式终止原因（供诊断，不下发原文）。
	LastError string
	// used 是本局已用题目集合，跨轮持久：同一局内跨轮不重复。
	used map[string]bool
}

// NewRoom creates a room and schedules the opening round. first is 0 or 1.
// used seeds the per-match question history (来自双方玩家的历史未用题），
// 使跨局优先抽未用过的题。
func NewRoom(id string, rules RuleSet, bank *QuestionBank, players [2]*Player, first int, rng *rand.Rand, now time.Time, used map[string]bool) (*Room, error) {
	if first != 0 && first != 1 {
		first = 0
	}
	if used == nil {
		used = map[string]bool{}
	}
	r := &Room{ID: id, Rules: rules, Bank: bank, Players: players, Rng: rng, First: first, used: used}
	if err := r.startRound(now, rules.MatchStart); err != nil {
		return nil, err
	}
	return r, nil
}

// QuestionIDsUsed returns the set of question ids used in this match so the
// hub can merge them into per-player history (跨局优先抽未用题).
func (r *Room) QuestionIDsUsed() map[string]bool {
	out := make(map[string]bool, len(r.used))
	for id := range r.used {
		out[id] = true
	}
	return out
}

func (r *Room) startRound(now time.Time, delay time.Duration) error {
	// 先抽题、后改状态：开题失败不破坏上一轮，调用方可以安全地显式结束或重试。
	nextFirst := r.First
	if r.Round+1 > 1 {
		nextFirst = r.Rng.IntN(2)
	}
	total := r.Rules.QuestionsPerPlayer * 2
	questions := make([]QuestionState, 0, total)
	used := r.used
	for i := 0; i < total; i++ {
		turn := (nextFirst + i) % 2
		q, err := r.Bank.Draw(r.Players[turn].Category, r.Rules.PreferredPercent, used, r.Rng)
		if err != nil {
			return fmt.Errorf("draw round question: %w", err)
		}
		used[q.ID] = true
		questions = append(questions, QuestionState{Question: *q, Index: i, Turn: turn})
	}
	r.Round++
	r.First = nextFirst
	r.Index = 0
	r.Current = nil
	r.Winner = nil
	r.EndReason = ""
	r.Finished = false
	for _, p := range r.Players {
		p.Score = 0
		p.Answered = 0
	}
	r.Questions = questions
	r.Phase = PhaseRoundStart
	r.NextAt = now.Add(delay)
	return nil
}

// Tick advances timers. It returns true when the visible room state changed.
func (r *Room) Tick(now time.Time) bool {
	if r.Finished {
		return false
	}
	switch r.Phase {
	case PhaseRoundStart:
		if !now.Before(r.NextAt) {
			r.ask(0, now)
			return true
		}
	case PhaseQuestion:
		if !now.Before(r.Deadline) {
			r.recordTimeout(now)
			return true
		}
	case PhaseReveal:
		if !now.Before(r.NextAt) {
			r.advance(now)
			return true
		}
	case PhaseRoundEnd:
		if !now.Before(r.NextAt) {
			if r.Winner != nil || r.Round >= r.Rules.MaxRounds {
				r.Phase = PhaseMatchEnd
				r.Finished = true
			} else if err := r.startRound(now, 0); err != nil {
				// 加赛轮开题失败：显式结束，不再静默复用上一轮题目。
				r.Finished = true
				r.EndReason = "question_error"
				r.LastError = err.Error()
			}
			return true
		}
	}
	return false
}

func (r *Room) ask(index int, now time.Time) {
	state := &r.Questions[index]
	state.Selected = nil
	state.Correct = nil
	state.deadline = now.Add(time.Duration(r.Rules.QuestionSeconds) * time.Second)
	r.Current = state
	r.Index = index
	r.Deadline = state.deadline
	r.Phase = PhaseQuestion
}

func (r *Room) recordTimeout(now time.Time) {
	if r.Current == nil {
		return
	}
	q := r.Current
	q.Selected = nil
	correct := false
	q.Correct = &correct
	r.Players[q.Turn].Answered++
	r.Players[q.Turn].TotalAnswered++
	r.Phase = PhaseReveal
	r.NextAt = now.Add(r.Rules.Reveal)
}

func (r *Room) advance(now time.Time) {
	if r.Index+1 >= len(r.Questions) {
		r.finishRound(now)
		return
	}
	r.ask(r.Index+1, now)
}

// Answer records one option for the active player.
func (r *Room) Answer(playerIndex int, questionID string, option int, now time.Time) error {
	if r.Finished || r.Phase != PhaseQuestion || r.Current == nil {
		return fmt.Errorf("not accepting answers")
	}
	if playerIndex < 0 || playerIndex > 1 {
		return fmt.Errorf("invalid player")
	}
	q := r.Current
	if q.Turn != playerIndex {
		return fmt.Errorf("not your turn")
	}
	if q.Question.ID != questionID {
		return fmt.Errorf("question changed")
	}
	if option < 0 || option > 3 {
		return fmt.Errorf("invalid option")
	}
	if now.After(q.deadline) {
		r.recordTimeout(now)
		return fmt.Errorf("answer timeout")
	}
	selected := option
	correct := option == q.Question.Answer
	q.Selected = &selected
	q.Correct = &correct
	if correct {
		r.Players[playerIndex].Score++
	}
	r.Players[playerIndex].Answered++
	r.Players[playerIndex].TotalAnswered++
	r.Phase = PhaseReveal
	r.NextAt = now.Add(r.Rules.Reveal)
	return nil
}

func (r *Room) finishRound(now time.Time) {
	scoreA := r.Players[0].Score
	scoreB := r.Players[1].Score
	r.RoundScores = append(r.RoundScores, RoundResult{Round: r.Round, Scores: [2]int{scoreA, scoreB}})
	r.Current = nil
	switch {
	case scoreA > scoreB:
		winner := 0
		r.Winner = &winner
		r.EndReason = "score"
	case scoreB > scoreA:
		winner := 1
		r.Winner = &winner
		r.EndReason = "score"
	case r.Round >= r.Rules.MaxRounds:
		r.Winner = nil
		r.EndReason = "draw"
	}
	r.Phase = PhaseRoundEnd
	r.NextAt = now.Add(r.Rules.RoundBreak)
}

// Forfeit ends the room. A forfeit before any answer is a cancellation with
// no winner and no loss (the manager refunds both wagers).
func (r *Room) Forfeit(playerIndex int, now time.Time) {
	if r.Finished {
		return
	}
	if playerIndex < 0 || playerIndex > 1 {
		return
	}
	total := r.Players[0].TotalAnswered + r.Players[1].TotalAnswered
	if total == 0 {
		r.EndReason = "cancel"
		r.Winner = nil
		r.Phase = PhaseMatchEnd
		r.Finished = true
		return
	}
	winner := 1 - playerIndex
	r.Winner = &winner
	r.EndReason = "forfeit"
	if len(r.RoundScores) == 0 || r.RoundScores[len(r.RoundScores)-1].Round != r.Round {
		r.RoundScores = append(r.RoundScores, RoundResult{Round: r.Round, Scores: [2]int{r.Players[0].Score, r.Players[1].Score}})
	}
	r.Current = nil
	r.Phase = PhaseMatchEnd
	r.Finished = true
}

// WinnerID returns the winning player id, or "" for a draw/cancel.
func (r *Room) WinnerID() string {
	if r.Winner == nil {
		return ""
	}
	return r.Players[*r.Winner].ID
}

// SnapshotView is the client-facing room state. It never exposes unscored
// answers: only the selected/correct fields of the current, revealed question.
type SnapshotView struct {
	MatchID       string        `json:"matchId"`
	Phase         Phase         `json:"phase"`
	Round         int           `json:"round"`
	MaxRounds     int           `json:"maxRounds"`
	ServerNow     int64         `json:"serverNow"`
	Players       [2]PlayerView `json:"players"`
	You           int           `json:"you"`
	Current       *QuestionView `json:"current,omitempty"`
	Deadline      int64         `json:"deadline,omitempty"`
	NextAt        int64         `json:"nextAt,omitempty"`
	RoundScores   []RoundResult `json:"roundScores"`
	WinnerID      string        `json:"winnerId,omitempty"`
	EndReason     string        `json:"endReason,omitempty"`
	FirstPlayerID string        `json:"firstPlayerId,omitempty"`
	TotalAnswered [2]int        `json:"totalAnswered"`
}

// PlayerView is a public player summary.
type PlayerView struct {
	PlayerID      string `json:"playerId"`
	Name          string `json:"name"`
	CharacterID   string `json:"characterId"`
	CharacterName string `json:"characterName"`
	Category      string `json:"category"`
	CategoryLabel string `json:"categoryLabel"`
	Score         int    `json:"score"`
	Answered      int    `json:"answered"`
	Stake         Stake  `json:"stake"`
}

// QuestionView is the public question, without the correct answer until reveal.
type QuestionView struct {
	ID            string   `json:"id"`
	Category      string   `json:"category"`
	CategoryLabel string   `json:"categoryLabel"`
	Stem          string   `json:"stem"`
	Options       []string `json:"options"`
	Index         int      `json:"index"`
	TurnPlayerID  string   `json:"turnPlayerId"`
	Selected      *int     `json:"selected,omitempty"`
	Correct       *bool    `json:"correct,omitempty"`
	CorrectIndex  *int     `json:"correctIndex,omitempty"`
}

func correctIndex(q *QuestionState) *int {
	if q == nil || q.Correct == nil {
		return nil
	}
	answer := q.Question.Answer
	return &answer
}

// Snapshot returns the room from one player's perspective.
func (r *Room) Snapshot(you int, now time.Time) SnapshotView {
	if you != 0 && you != 1 {
		you = 0
	}
	out := SnapshotView{
		MatchID:       r.ID,
		Phase:         r.Phase,
		Round:         r.Round,
		MaxRounds:     r.Rules.MaxRounds,
		ServerNow:     now.UnixMilli(),
		You:           you,
		RoundScores:   append([]RoundResult{}, r.RoundScores...),
		WinnerID:      r.WinnerID(),
		EndReason:     r.EndReason,
		FirstPlayerID: r.Players[r.First].ID,
		TotalAnswered: [2]int{r.Players[0].TotalAnswered, r.Players[1].TotalAnswered},
	}
	for i, p := range r.Players {
		out.Players[i] = PlayerView{
			PlayerID:      p.ID,
			Name:          p.Name,
			CharacterID:   p.CharacterID,
			CharacterName: p.CharacterName,
			Category:      p.Category,
			CategoryLabel: p.CategoryLabel,
			Score:         p.Score,
			Answered:      p.Answered,
			Stake:         p.Stake,
		}
	}
	if r.Current != nil {
		q := r.Current
		out.Current = &QuestionView{
			ID:            q.Question.ID,
			Category:      q.Question.Category,
			CategoryLabel: q.Question.CategoryLabel,
			Stem:          q.Question.Stem,
			Options:       append([]string(nil), q.Question.Options...),
			Index:         q.Index,
			TurnPlayerID:  r.Players[q.Turn].ID,
			Selected:      q.Selected,
			Correct:       q.Correct,
			CorrectIndex:  correctIndex(q),
		}
		out.Deadline = q.deadline.UnixMilli()
	}
	if !r.NextAt.IsZero() {
		out.NextAt = r.NextAt.UnixMilli()
	}
	return out
}
