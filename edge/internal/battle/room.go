package battle

import (
	"fmt"
	"math/rand/v2"
	"time"
)

// Phase is the public room state machine phase.
type Phase string

const (
	PhaseAugment    Phase = "augment"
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
	AugmentSeconds     int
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
	ID                 string
	Name               string
	CharacterID        string
	CharacterName      string
	Category           string
	CategoryLabel      string
	Stake              Stake
	LoadoutCardIDs     []string
	LoadoutTags        [][]string
	Synergy            SynergyProfile
	Augments           []AugmentDef
	Score              int
	Answered           int
	TotalAnswered      int
	Streak             int
	BreakCharges       int
	SwapCharges        int
	NegativeShields    int
	WrongForgives      int
	DingxinwanUsed     bool
	TianmingCharges    int
	TideUsed           bool
	LastEventTriggered bool
	DoubleStakeAugment bool
}

// HasAugment reports whether the player has selected the given augment ID.
func (p *Player) HasAugment(id string) bool {
	for _, a := range p.Augments {
		if a.ID == id {
			return true
		}
	}
	return false
}

// QuestionState carries the secret answer while a round is in progress.
type QuestionState struct {
	Question       Question
	Index          int
	Turn           int
	Selected       *int
	Correct        *bool
	Event          *QuestionEvent
	Eliminated     []int
	UsedBreak      bool
	ScoreBreakdown []string
	PointsDelta    int
	AskedAt        time.Time
	DurationSec    int
	deadline       time.Time
}

// AugmentPhaseState tracks an active 3-choice roguelike augment selection.
type AugmentPhaseState struct {
	Stage    string        `json:"stage"` // open | mid
	Tier     string        `json:"tier"`  // silver | gold
	Choices  [2][]AugmentDef `json:"-"`
	Rerolled [2]bool       `json:"-"`
	Selected [2]string     `json:"-"`
	Deadline time.Time     `json:"-"`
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

	RoundScores    []RoundResult
	Winner         *int
	EndReason      string
	Finished       bool
	Augment        *AugmentPhaseState
	MidAugmentDone bool
	RoundEvents    int
	LastEventType  string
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
	for _, p := range players {
		if p != nil {
			p.Synergy = EvaluateSynergies(p.LoadoutTags, nil)
			p.NegativeShields = p.Synergy.NegativeShields
		}
	}
	r := &Room{ID: id, Rules: rules, Bank: bank, Players: players, Rng: rng, First: first, used: used}
	if err := r.startRound(now, rules.MatchStart); err != nil {
		return nil, err
	}
	if rules.AugmentSeconds > 0 {
		r.startAugmentPhase("open", "silver", now)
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
		prefPct := r.Rules.PreferredPercent
		if r.Players[turn].Synergy.PreferredPercent > prefPct {
			prefPct = r.Players[turn].Synergy.PreferredPercent
		}
		q, err := r.Bank.Draw(r.Players[turn].Category, prefPct, used, r.Rng)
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
	r.RoundEvents = 0
	r.LastEventType = ""
	for _, p := range r.Players {
		p.Score = 0
		p.Answered = 0
		p.Streak = 0
		p.BreakCharges = p.Synergy.BreakCharges
		if p.HasAugment("wengu") {
			p.BreakCharges++
		}
		p.WrongForgives = p.Synergy.WrongForgives
		p.TideUsed = false
		p.LastEventTriggered = false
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
	case PhaseAugment:
		if r.Augment != nil && !now.Before(r.Augment.Deadline) {
			r.finishAugmentPhase(now)
			return true
		}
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
	state.UsedBreak = false
	state.ScoreBreakdown = nil
	state.PointsDelta = 0
	p := r.Players[state.Turn]

	durSec := r.Rules.QuestionSeconds + p.Synergy.ExtraSeconds
	if p.HasAugment("chaguan") {
		durSec += 3
	}
	if p.HasAugment("beishui") {
		durSec -= 4
	}
	if r.Rules.AugmentSeconds > 0 {
		ev := RollQuestionEvent(state.Question, index, len(r.Questions), r.RoundEvents, r.LastEventType, p, r.Rng)
		if ev != nil {
			state.Event = ev
			r.RoundEvents++
			r.LastEventType = ev.Type
			p.LastEventTriggered = true
			if ev.Type == EventRushClock && !ev.NegatedBySynergy {
				durSec = 8 + p.Synergy.ExtraSeconds
			}
		}
	}
	if durSec < 5 {
		durSec = 5
	}
	if p.TianmingCharges > 0 {
		p.TianmingCharges--
		if opt := pickWrongOption(state.Question, state.Eliminated, r.Rng); opt >= 0 {
			state.Eliminated = append(state.Eliminated, opt)
		}
	}

	state.AskedAt = now
	state.DurationSec = durSec
	state.deadline = now.Add(time.Duration(durSec) * time.Second)
	r.Current = state
	r.Index = index
	r.Deadline = state.deadline
	r.Phase = PhaseQuestion
}

func pickWrongOption(q Question, existing []int, rng *rand.Rand) int {
	skip := make(map[int]bool, len(existing))
	for _, e := range existing {
		skip[e] = true
	}
	var wrongs []int
	for i := range q.Options {
		if i != q.Answer && !skip[i] {
			wrongs = append(wrongs, i)
		}
	}
	if len(wrongs) == 0 {
		return -1
	}
	return wrongs[rng.IntN(len(wrongs))]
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
	if r.Round == 1 && !r.MidAugmentDone && r.Rules.AugmentSeconds > 0 && r.Index+1 == len(r.Questions)/2 {
		r.MidAugmentDone = true
		tier := "silver"
		if r.Rng.IntN(100) < 70 {
			tier = "gold"
		}
		r.startAugmentPhase("mid", tier, now)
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
		r.applyCorrectScore(playerIndex, q, now)
	} else {
		r.applyWrongPenalty(playerIndex, q)
	}
	r.Players[playerIndex].Answered++
	r.Players[playerIndex].TotalAnswered++
	r.Phase = PhaseReveal
	r.NextAt = now.Add(r.Rules.Reveal)
	return nil
}

func (r *Room) applyCorrectScore(playerIndex int, q *QuestionState, now time.Time) {
	p := r.Players[playerIndex]
	op := r.Players[1-playerIndex]
	wasBehind := p.Score < op.Score

	p.Streak++
	if p.HasAugment("wenzha") && p.Streak > 3 {
		p.Streak = 3
	}

	base := 10
	bonus := 0
	var breakdown []string
	breakdown = append(breakdown, "基础+10")

	if p.Synergy.ComboBonus > 0 && p.Streak >= 2 {
		bonus += p.Synergy.ComboBonus
		breakdown = append(breakdown, fmt.Sprintf("风雅连击+%d", p.Synergy.ComboBonus))
	}
	if p.Synergy.Levels["elegance"] == 4 && p.Streak == 5 {
		p.BreakCharges++
		breakdown = append(breakdown, "5连对赠破局")
	}
	if q.UsedBreak && p.Synergy.BreakBonusPoints > 0 {
		bonus += p.Synergy.BreakBonusPoints
		breakdown = append(breakdown, fmt.Sprintf("英杰破局+%d", p.Synergy.BreakBonusPoints))
	}
	if p.Synergy.FastBonus > 0 && q.deadline.Sub(now) >= time.Duration(p.Synergy.FastThresholdSec)*time.Second {
		bonus += p.Synergy.FastBonus
		breakdown = append(breakdown, fmt.Sprintf("山水疾速+%d", p.Synergy.FastBonus))
	}
	if q.Question.Category == p.Category {
		if p.Synergy.PreferredBonus > 0 {
			bonus += p.Synergy.PreferredBonus
			breakdown = append(breakdown, fmt.Sprintf("三坊主场+%d", p.Synergy.PreferredBonus))
		}
		if p.HasAugment("fangxiang_guide") {
			bonus += 2
			breakdown = append(breakdown, "导游+2")
		}
	}
	if wasBehind && p.Synergy.UnderdogBonus > 0 {
		bonus += p.Synergy.UnderdogBonus
		breakdown = append(breakdown, fmt.Sprintf("江海追分+%d", p.Synergy.UnderdogBonus))
	}
	if p.Synergy.PostEventBonus > 0 && p.LastEventTriggered {
		bonus += p.Synergy.PostEventBonus
		p.LastEventTriggered = false
		breakdown = append(breakdown, fmt.Sprintf("民俗奇遇+%d", p.Synergy.PostEventBonus))
	}
	if p.Synergy.LateRoundBonus > 0 && p.Answered >= 7 {
		bonus += p.Synergy.LateRoundBonus
		breakdown = append(breakdown, fmt.Sprintf("古刹定力+%d", p.Synergy.LateRoundBonus))
	}
	if p.HasAugment("jifeng") && now.Sub(q.AskedAt) <= 5*time.Second {
		bonus += 3
		breakdown = append(breakdown, "疾风+3")
	}
	if p.HasAugment("houji") && p.Answered >= r.Rules.QuestionsPerPlayer-3 {
		bonus += 4
		breakdown = append(breakdown, "厚积+4")
	}
	if p.HasAugment("beishui") {
		bonus += 6
		breakdown = append(breakdown, "背水+6")
	}
	if p.HasAugment("guzhu") {
		bonus += 5
		breakdown = append(breakdown, "孤注+5")
	}
	if p.HasAugment("jiban_gongming") && len(p.Synergy.Active) > 0 {
		b := len(p.Synergy.Active) * 2
		if b > 6 {
			b = 6
		}
		bonus += b
		breakdown = append(breakdown, fmt.Sprintf("羁绊共鸣+%d", b))
	}
	if bonus > 10 {
		bonus = 10
	}

	total := base + bonus
	if q.Event != nil && q.Event.Type == EventRushClock {
		total += 5
		breakdown = append(breakdown, "电光+5")
	}
	if q.Event != nil && q.Event.Type == EventDoubleScore {
		total *= 2
		if total > 30 {
			total = 30
		}
		breakdown = append(breakdown, "鸿运翻倍")
	}
	if wasBehind && op.Score-p.Score >= 10 && p.HasAugment("nifeng") {
		total = (total * 3) / 2
		breakdown = append(breakdown, "逆风×1.5")
	}

	p.Score += total
	if wasBehind && p.Score > op.Score && p.Synergy.SurpassBonus > 0 && !p.TideUsed {
		p.TideUsed = true
		p.Score += p.Synergy.SurpassBonus
		total += p.Synergy.SurpassBonus
		breakdown = append(breakdown, fmt.Sprintf("潮涌反超+%d", p.Synergy.SurpassBonus))
	}
	if q.Event != nil && q.Event.Type == EventStealPoint {
		steal := 3
		if op.Score < steal {
			steal = op.Score
		}
		op.Score -= steal
		p.Score += steal
		total += steal
		if steal > 0 {
			breakdown = append(breakdown, fmt.Sprintf("顺手牵羊+%d", steal))
		}
	}
	q.PointsDelta = total
	q.ScoreBreakdown = breakdown
}

func (r *Room) applyWrongPenalty(playerIndex int, q *QuestionState) {
	p := r.Players[playerIndex]
	op := r.Players[1-playerIndex]

	if p.WrongForgives > 0 {
		p.WrongForgives--
		keep := p.Synergy.WrongKeepPoints
		p.Score += keep
		q.PointsDelta = keep
		q.ScoreBreakdown = []string{fmt.Sprintf("食肆容错+%d", keep)}
	} else {
		if !p.HasAugment("wenzha") {
			p.Streak = 0
		}
		if p.HasAugment("dingxinwan") && !p.DingxinwanUsed {
			p.DingxinwanUsed = true
			p.Score += 5
			q.PointsDelta = 5
			q.ScoreBreakdown = []string{"定心丸+5"}
		} else if p.HasAugment("guzhu") {
			deduct := 3
			if p.Score < deduct {
				deduct = p.Score
			}
			p.Score -= deduct
			q.PointsDelta = -deduct
			q.ScoreBreakdown = []string{fmt.Sprintf("孤注-%d", deduct)}
		}
	}
	if op.HasAugment("jiehua") {
		op.Score += 2
	}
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

// SelectAugment records a player's choice during PhaseAugment.
func (r *Room) SelectAugment(playerIndex int, augmentID string, now time.Time) error {
	if r.Finished || r.Phase != PhaseAugment || r.Augment == nil {
		return fmt.Errorf("not in augment phase")
	}
	if playerIndex < 0 || playerIndex > 1 {
		return fmt.Errorf("invalid player")
	}
	if r.Augment.Selected[playerIndex] != "" {
		return fmt.Errorf("augment already selected")
	}
	valid := false
	for _, c := range r.Augment.Choices[playerIndex] {
		if c.ID == augmentID {
			valid = true
			break
		}
	}
	if !valid {
		return fmt.Errorf("invalid augment choice")
	}
	r.Augment.Selected[playerIndex] = augmentID
	r.applyAugmentToPlayer(playerIndex, augmentID)
	if r.Augment.Selected[0] != "" && r.Augment.Selected[1] != "" {
		r.finishAugmentPhase(now)
	}
	return nil
}

// RerollAugment deals 3 fresh choices once per augment phase.
func (r *Room) RerollAugment(playerIndex int) ([]AugmentDef, error) {
	if r.Finished || r.Phase != PhaseAugment || r.Augment == nil {
		return nil, fmt.Errorf("not in augment phase")
	}
	if playerIndex < 0 || playerIndex > 1 {
		return nil, fmt.Errorf("invalid player")
	}
	if r.Augment.Selected[playerIndex] != "" {
		return nil, fmt.Errorf("augment already selected")
	}
	if r.Augment.Rerolled[playerIndex] {
		return nil, fmt.Errorf("reroll already used")
	}
	r.Augment.Rerolled[playerIndex] = true
	owned := map[string]bool{}
	for _, a := range r.Players[playerIndex].Augments {
		owned[a.ID] = true
	}
	for _, c := range r.Augment.Choices[playerIndex] {
		owned[c.ID] = true
	}
	choices := DealAugmentChoices(r.Augment.Tier, owned, r.Rng)
	r.Augment.Choices[playerIndex] = choices
	return choices, nil
}

// UseSkill activates an in-battle active skill ("break" or "swap") during the player's turn.
func (r *Room) UseSkill(playerIndex int, skill string, now time.Time) error {
	if r.Finished || r.Phase != PhaseQuestion || r.Current == nil {
		return fmt.Errorf("not in question phase")
	}
	if r.Current.Turn != playerIndex || r.Current.Selected != nil {
		return fmt.Errorf("not your turn")
	}
	p := r.Players[playerIndex]
	switch skill {
	case "break":
		if p.BreakCharges <= 0 {
			return fmt.Errorf("no break charges")
		}
		opt := pickWrongOption(r.Current.Question, r.Current.Eliminated, r.Rng)
		if opt < 0 {
			return fmt.Errorf("no wrong option left")
		}
		p.BreakCharges--
		r.Current.UsedBreak = true
		r.Current.Eliminated = append(r.Current.Eliminated, opt)
		return nil
	case "swap":
		if p.SwapCharges <= 0 {
			return fmt.Errorf("no swap charges")
		}
		q, err := r.Bank.Draw(p.Category, r.Rules.PreferredPercent, r.used, r.Rng)
		if err != nil {
			return err
		}
		r.used[q.ID] = true
		p.SwapCharges--
		r.Current.Question = *q
		r.Current.Eliminated = nil
		r.Current.Event = nil
		r.Current.AskedAt = now
		r.Current.deadline = now.Add(time.Duration(r.Current.DurationSec) * time.Second)
		r.Deadline = r.Current.deadline
		return nil
	default:
		return fmt.Errorf("unknown skill")
	}
}

func (r *Room) startAugmentPhase(stage, tier string, now time.Time) {
	var choices [2][]AugmentDef
	for i := 0; i < 2; i++ {
		owned := map[string]bool{}
		for _, a := range r.Players[i].Augments {
			owned[a.ID] = true
		}
		choices[i] = DealAugmentChoices(tier, owned, r.Rng)
	}
	r.Augment = &AugmentPhaseState{
		Stage:    stage,
		Tier:     tier,
		Choices:  choices,
		Deadline: now.Add(time.Duration(r.Rules.AugmentSeconds) * time.Second),
	}
	r.Phase = PhaseAugment
	r.Deadline = r.Augment.Deadline
}

func (r *Room) finishAugmentPhase(now time.Time) {
	if r.Augment == nil {
		return
	}
	for i := 0; i < 2; i++ {
		if r.Augment.Selected[i] == "" && len(r.Augment.Choices[i]) > 0 {
			id := r.Augment.Choices[i][0].ID
			r.Augment.Selected[i] = id
			r.applyAugmentToPlayer(i, id)
		}
	}
	stage := r.Augment.Stage
	r.Augment = nil
	if stage == "open" {
		r.Phase = PhaseRoundStart
		r.NextAt = now.Add(r.Rules.MatchStart)
	} else {
		r.ask(r.Index+1, now)
	}
}

func (r *Room) applyAugmentToPlayer(playerIndex int, augmentID string) {
	def, ok := FindAugment(augmentID)
	if !ok {
		return
	}
	p := r.Players[playerIndex]
	p.Augments = append(p.Augments, def)
	switch augmentID {
	case "wengu":
		p.BreakCharges++
	case "fengxionghuaji":
		p.NegativeShields++
	case "tianming":
		p.TianmingCharges += 2
	case "yihua":
		p.SwapCharges++
	case "shuangbei_chouma":
		p.DoubleStakeAugment = true
	case "linshi_yuanjun":
		if len(allSynergies) > 0 {
			tag := allSynergies[r.Rng.IntN(len(allSynergies))].ID
			p.Synergy = EvaluateSynergies(p.LoadoutTags, map[string]int{tag: 1})
		}
	case "quanneng_jiban":
		bonus := map[string]int{}
		for _, tags := range p.LoadoutTags {
			for _, t := range tags {
				bonus[t] = 1
			}
		}
		p.Synergy = EvaluateSynergies(p.LoadoutTags, bonus)
	}
}

// WinnerID returns the winning player id, or "" for a draw/cancel.
func (r *Room) WinnerID() string {
	if r.Winner == nil {
		return ""
	}
	return r.Players[*r.Winner].ID
}

// AugmentView is the player-scoped view of an active 3-choice augment phase.
type AugmentView struct {
	Stage            string       `json:"stage"`
	Tier             string       `json:"tier"`
	Choices          []AugmentDef `json:"choices"`
	Rerolled         bool         `json:"rerolled"`
	SelectedID       string       `json:"selectedId,omitempty"`
	OpponentSelected bool         `json:"opponentSelected"`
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
	Augment       *AugmentView  `json:"augment,omitempty"`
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
	PlayerID        string          `json:"playerId"`
	Name            string          `json:"name"`
	CharacterID     string          `json:"characterId"`
	CharacterName   string          `json:"characterName"`
	Category        string          `json:"category"`
	CategoryLabel   string          `json:"categoryLabel"`
	Score           int             `json:"score"`
	Answered        int             `json:"answered"`
	Stake           Stake           `json:"stake"`
	ActiveSynergies []ActiveSynergy `json:"activeSynergies,omitempty"`
	Augments        []AugmentDef    `json:"augments,omitempty"`
	Streak          int             `json:"streak"`
	BreakCharges    int             `json:"breakCharges"`
	SwapCharges     int             `json:"swapCharges"`
	NegativeShields int             `json:"negativeShields"`
}

// QuestionView is the public question, without the correct answer until reveal.
type QuestionView struct {
	ID             string         `json:"id"`
	Category       string         `json:"category"`
	CategoryLabel  string         `json:"categoryLabel"`
	Stem           string         `json:"stem"`
	Options        []string       `json:"options"`
	Index          int            `json:"index"`
	TurnPlayerID   string         `json:"turnPlayerId"`
	Selected       *int           `json:"selected,omitempty"`
	Correct        *bool          `json:"correct,omitempty"`
	CorrectIndex   *int           `json:"correctIndex,omitempty"`
	Event          *QuestionEvent `json:"event,omitempty"`
	Eliminated     []int          `json:"eliminated,omitempty"`
	ScoreBreakdown []string       `json:"scoreBreakdown,omitempty"`
	PointsDelta    int            `json:"pointsDelta,omitempty"`
	DurationSec    int            `json:"durationSec,omitempty"`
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
			PlayerID:        p.ID,
			Name:            p.Name,
			CharacterID:     p.CharacterID,
			CharacterName:   p.CharacterName,
			Category:        p.Category,
			CategoryLabel:   p.CategoryLabel,
			Score:           p.Score,
			Answered:        p.Answered,
			Stake:           p.Stake,
			ActiveSynergies: p.Synergy.Active,
			Augments:        p.Augments,
			Streak:          p.Streak,
			BreakCharges:    p.BreakCharges,
			SwapCharges:     p.SwapCharges,
			NegativeShields: p.NegativeShields,
		}
	}
	if r.Augment != nil {
		out.Augment = &AugmentView{
			Stage:            r.Augment.Stage,
			Tier:             r.Augment.Tier,
			Choices:          append([]AugmentDef(nil), r.Augment.Choices[you]...),
			Rerolled:         r.Augment.Rerolled[you],
			SelectedID:       r.Augment.Selected[you],
			OpponentSelected: r.Augment.Selected[1-you] != "",
		}
		out.Deadline = r.Augment.Deadline.UnixMilli()
	}
	if r.Current != nil {
		q := r.Current
		out.Current = &QuestionView{
			ID:             q.Question.ID,
			Category:       q.Question.Category,
			CategoryLabel:  q.Question.CategoryLabel,
			Stem:           q.Question.Stem,
			Options:        append([]string(nil), q.Question.Options...),
			Index:          q.Index,
			TurnPlayerID:   r.Players[q.Turn].ID,
			Selected:       q.Selected,
			Correct:        q.Correct,
			CorrectIndex:   correctIndex(q),
			Event:          q.Event,
			Eliminated:     append([]int(nil), q.Eliminated...),
			ScoreBreakdown: append([]string(nil), q.ScoreBreakdown...),
			PointsDelta:    q.PointsDelta,
			DurationSec:    q.DurationSec,
		}
		out.Deadline = q.deadline.UnixMilli()
	}
	if !r.NextAt.IsZero() {
		out.NextAt = r.NextAt.UnixMilli()
	}
	return out
}
