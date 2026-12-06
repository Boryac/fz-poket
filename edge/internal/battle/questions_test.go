package battle

import (
	"encoding/json"
	"testing"
)

// P1-13：坏题在加载时剔除并告警，Count() 反映真实可用数。
func TestFilterQuestionsDropsInvalidAndCountsUsable(t *testing.T) {
	rows := []Question{
		{ID: "ok1", Category: "history", Options: []string{"a", "b", "c", "d"}, Answer: 0},
		{ID: "bad-opts", Category: "history", Options: []string{"a", "b"}, Answer: 0},
		{ID: "bad-ans", Category: "food", Options: []string{"a", "b", "c", "d"}, Answer: 4},
		{ID: "ok2", Category: "food", Options: []string{"a", "b", "c", "d"}, Answer: 3},
	}
	valid, dropped := filterQuestions(rows)
	if dropped != 2 {
		t.Fatalf("dropped = %d, want 2", dropped)
	}
	if len(valid) != 2 {
		t.Fatalf("valid = %d, want 2", len(valid))
	}
	for _, v := range valid {
		if len(v.Options) != 4 || v.Answer < 0 || v.Answer > 3 {
			t.Fatalf("invalid question survived filter: %+v", v)
		}
	}
}

// 真实题库无坏题时 Count 等于行数，且与分类索引一致。
func TestQuestionBankCountMatchesUsableRows(t *testing.T) {
	bank, err := LoadQuestionBank()
	if err != nil {
		t.Fatalf("load question bank: %v", err)
	}
	raw, err := questionsFS.ReadFile("content/questions.json")
	if err != nil {
		t.Fatal(err)
	}
	var rows []Question
	if err := json.Unmarshal(raw, &rows); err != nil {
		t.Fatal(err)
	}
	valid, _ := filterQuestions(rows)
	if bank.Count() != len(valid) {
		t.Fatalf("Count() = %d, want usable %d", bank.Count(), len(valid))
	}
	sum := 0
	for _, list := range bank.byCategory {
		sum += len(list)
	}
	if sum != bank.Count() {
		t.Fatalf("byCategory sum = %d, Count() = %d", sum, bank.Count())
	}
}
