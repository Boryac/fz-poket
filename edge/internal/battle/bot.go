package battle

import (
	"fmt"
	"math/rand/v2"
	"strings"
	"time"

	"fzd/internal/engineclient"
)

// IsBotPlayerID reports whether a player ID belongs to an in-memory AI opponent.
func IsBotPlayerID(id string) bool {
	return strings.HasPrefix(id, "bot-")
}

// NewBotPlayer builds a realistic AI opponent matching the human's stake tier.
// Bot players are never written to the players, battle_stakes, or battle_queue_log tables.
func NewBotPlayer(cfg *engineclient.BattleConfig, stake Stake, rng *rand.Rand) *Player {
	char := engineclient.BattleCharacter{
		ID:            "lin-zexu",
		Name:          "林则徐",
		Category:      "history",
		CategoryLabel: "闽都史话",
	}
	if cfg != nil && len(cfg.Characters) > 0 {
		char = cfg.Characters[rng.IntN(len(cfg.Characters))]
	}
	botNames := []string{"榕城书生", "坊巷旅人", "闽江钓客", "鼓山茶客", "三坊画师"}
	name := botNames[rng.IntN(len(botNames))]
	return &Player{
		ID:            fmt.Sprintf("bot-%d", rng.Uint64()),
		Name:          name,
		CharacterID:   char.ID,
		CharacterName: char.Name,
		Category:      char.Category,
		CategoryLabel: char.CategoryLabel,
		Stake:         stake,
	}
}

// BotController drives adaptive answer timing and accuracy for a single AI player
// so matches stay competitive (roughly 35%-85% accuracy depending on score gap).
type BotController struct {
	BotIndex   int
	QuestionID string
	AnswerAt   time.Time
}

// Step updates or returns whether the bot should answer now.
// It also handles PhaseAugment by picking a random augment after 1.5s.
func (bc *BotController) Step(room *Room, now time.Time, rng *rand.Rand) (shouldAnswer bool, option int) {
	if room == nil || room.Finished {
		bc.QuestionID = ""
		return false, 0
	}
	if room.Phase == PhaseAugment && room.Augment != nil {
		if room.Augment.Selected[bc.BotIndex] == "" && len(room.Augment.Choices[bc.BotIndex]) > 0 {
			choices := room.Augment.Choices[bc.BotIndex]
			_ = room.SelectAugment(bc.BotIndex, choices[rng.IntN(len(choices))].ID, now)
		}
		return false, 0
	}
	if room.Phase != PhaseQuestion || room.Current == nil {
		bc.QuestionID = ""
		return false, 0
	}
	if room.Current.Turn != bc.BotIndex || room.Current.Selected != nil {
		return false, 0
	}
	if bc.QuestionID != room.Current.Question.ID {
		bc.QuestionID = room.Current.Question.ID
		delay := time.Duration(2200+rng.IntN(6300)) * time.Millisecond
		maxAt := room.Deadline.Add(-400 * time.Millisecond)
		at := now.Add(delay)
		if at.After(maxAt) {
			at = maxAt
		}
		if at.Before(now) {
			at = now
		}
		bc.AnswerAt = at
		return false, 0
	}
	if now.Before(bc.AnswerAt) {
		return false, 0
	}
	bc.QuestionID = ""
	return true, bc.chooseOption(room, rng)
}

func (bc *BotController) chooseOption(room *Room, rng *rand.Rand) int {
	q := room.Current.Question
	humanIdx := 1 - bc.BotIndex
	botScore := room.Players[bc.BotIndex].Score
	humanScore := room.Players[humanIdx].Score

	// Base accuracy 60%; adjust by score diff and clamp to [0.35, 0.85]
	// so the AI neither steamrolls nor throws every game.
	diff := botScore - humanScore
	acc := 0.60 - float64(diff)*0.12
	if acc < 0.35 {
		acc = 0.35
	}
	if acc > 0.85 {
		acc = 0.85
	}

	if rng.Float64() < acc {
		return q.Answer
	}
	nOpts := len(q.Options)
	if nOpts <= 1 {
		return 0
	}
	wrong := rng.IntN(nOpts - 1)
	if wrong >= q.Answer {
		wrong++
	}
	return wrong
}
