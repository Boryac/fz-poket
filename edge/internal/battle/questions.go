package battle

import (
	"embed"
	"encoding/json"
	"fmt"
	"log/slog"
	"math/rand/v2"
)

//go:embed content/questions.json
var questionsFS embed.FS

// Question is the server-side form. Answer is never sent to clients before reveal.
type Question struct {
	ID            string   `json:"id"`
	Category      string   `json:"category"`
	CategoryLabel string   `json:"categoryLabel"`
	Stem          string   `json:"stem"`
	Options       []string `json:"options"`
	Answer        int      `json:"answer"`
}

// QuestionBank indexes the embedded question set by category.
type QuestionBank struct {
	byCategory map[string][]Question
	all        []Question
}

// LoadQuestionBank decodes the generated questions.json embedded in the binary.
func LoadQuestionBank() (*QuestionBank, error) {
	raw, err := questionsFS.ReadFile("content/questions.json")
	if err != nil {
		return nil, fmt.Errorf("read battle questions: %w", err)
	}
	var rows []Question
	if err := json.Unmarshal(raw, &rows); err != nil {
		return nil, fmt.Errorf("decode battle questions: %w", err)
	}
	if len(rows) == 0 {
		return nil, fmt.Errorf("battle questions are empty")
	}
	valid, dropped := filterQuestions(rows)
	bank := &QuestionBank{byCategory: map[string][]Question{}, all: valid}
	if dropped > 0 {
		// 坏题不再静默丢弃：启动告警，Count() 反映真实可用数。
		slog.Warn("battle question bank: dropped invalid questions",
			"dropped", dropped, "loaded", len(rows), "usable", len(valid))
	}
	for _, row := range valid {
		bank.byCategory[row.Category] = append(bank.byCategory[row.Category], row)
	}
	for category, list := range bank.byCategory {
		if len(list) == 0 {
			delete(bank.byCategory, category)
		}
	}
	return bank, nil
}

// filterQuestions drops structurally invalid rows (options != 4 or answer out
// of range) and returns the usable questions plus the dropped count.
func filterQuestions(rows []Question) ([]Question, int) {
	valid := make([]Question, 0, len(rows))
	dropped := 0
	for _, row := range rows {
		if len(row.Options) != 4 || row.Answer < 0 || row.Answer > 3 {
			dropped++
			continue
		}
		valid = append(valid, row)
	}
	return valid, dropped
}

// Draw picks a question for a player's preferred category. preferredPercent
// controls how often the preferred category is used; the rest is drawn across
// every other category. Questions in used are never returned twice.
func (b *QuestionBank) Draw(preferred string, preferredPercent int, used map[string]bool, rng *rand.Rand) (*Question, error) {
	if len(b.all) == 0 {
		return nil, fmt.Errorf("battle question bank is empty")
	}
	// try 返回该分类中的未用题；分类内题目已全部用过则返回 nil，交由调用方
	// 继续尝试其他分类——仅整个题库耗尽后才允许复用已用题。
	try := func(list []Question) *Question {
		start := rng.IntN(len(list))
		for i := 0; i < len(list); i++ {
			candidate := list[(start+i)%len(list)]
			if !used[candidate.ID] {
				return &candidate
			}
		}
		return nil
	}

	usePreferred := preferredPercent > 0 && rng.IntN(100) < preferredPercent
	if usePreferred {
		if list := b.byCategory[preferred]; len(list) > 0 {
			if q := try(list); q != nil {
				return q, nil
			}
		}
	}

	// Weighted category order: preferred first, then all categories shuffled.
	categories := make([]string, 0, len(b.byCategory))
	for category := range b.byCategory {
		categories = append(categories, category)
	}
	for i := len(categories) - 1; i > 0; i-- {
		j := rng.IntN(i + 1)
		categories[i], categories[j] = categories[j], categories[i]
	}
	for _, category := range categories {
		if q := try(b.byCategory[category]); q != nil {
			return q, nil
		}
	}
	// 所有分类的题均已用过：题库耗尽后允许复用，不报错。
	for _, category := range categories {
		if list := b.byCategory[category]; len(list) > 0 {
			return &list[rng.IntN(len(list))], nil
		}
	}
	return nil, fmt.Errorf("battle question bank exhausted")
}

// Count returns the number of usable questions (for tests and health checks).
func (b *QuestionBank) Count() int { return len(b.all) }
