package store

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
)

// 老库迁移：已有活动的玩家应被标记 skipped=1，不再被强制拉进开场剧情。
func TestMigrateStoryV1MarksActivePlayersSkipped(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "old.db")

	// 模拟迁移前的旧库：只有 players 与 user_cards，且玩家已有卡牌。
	old, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("open raw: %v", err)
	}
	stmts := []string{
		`CREATE TABLE players (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, recovery_secret TEXT NOT NULL DEFAULT '', display_name TEXT NOT NULL DEFAULT '', avatar TEXT NOT NULL DEFAULT '')`,
		`CREATE TABLE user_cards (id TEXT PRIMARY KEY, player_id TEXT NOT NULL, pack_id TEXT, card_def_id TEXT NOT NULL, poi_id TEXT NOT NULL, obtained_at INTEGER NOT NULL, source TEXT NOT NULL DEFAULT 'pack', is_new INTEGER NOT NULL DEFAULT 1, settled INTEGER NOT NULL DEFAULT 0, decomposed INTEGER NOT NULL DEFAULT 0, decomposed_at INTEGER, UNIQUE(pack_id, card_def_id))`,
	}
	for _, q := range stmts {
		if _, err := old.Exec(q); err != nil {
			t.Fatalf("old schema: %v", err)
		}
	}
	if _, err := old.Exec(`INSERT INTO players (id, created_at) VALUES ('p-old', 1)`); err != nil {
		t.Fatalf("insert player: %v", err)
	}
	if _, err := old.Exec(`INSERT INTO user_cards (id, player_id, card_def_id, poi_id, obtained_at, settled) VALUES ('c1', 'p-old', 'card-n-01', 'poi-sanfang', 1, 1)`); err != nil {
		t.Fatalf("insert card: %v", err)
	}
	if err := old.Close(); err != nil {
		t.Fatalf("close old: %v", err)
	}

	s, err := Open(dbPath)
	if err != nil {
		t.Fatalf("open migrated: %v", err)
	}
	defer s.Close()

	st, err := s.StoryState(context.Background(), "p-old")
	if err != nil {
		t.Fatalf("story state: %v", err)
	}
	if !st.Skipped {
		t.Fatalf("active legacy player should be skipped, got %+v", st)
	}
}

// 全新库：新玩家不写 story_state 行，按「fresh」走第一幕。
func TestMigrateStoryV1LeavesFreshPlayersAlone(t *testing.T) {
	s := newTestStore(t)

	p, err := s.CreatePlayer(context.Background())
	if err != nil {
		t.Fatalf("create player: %v", err)
	}
	_, err = s.StoryState(context.Background(), p.ID)
	if err == nil {
		t.Fatalf("fresh player should have no story_state row")
	}
	if err != ErrNotFound {
		t.Fatalf("expect ErrNotFound, got %v", err)
	}
}

// 完成步骤的幂等：第二次完成不重复执行 grant。
func TestStoryCompleteStepIdempotent(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, err := s.CreatePlayer(ctx)
	if err != nil {
		t.Fatalf("create player: %v", err)
	}

	calls := 0
	grant := func(tx *sql.Tx) error {
		calls++
		return nil
	}
	first, err := s.StoryCompleteStep(ctx, p.ID, "s1-1", grant)
	if err != nil {
		t.Fatalf("first complete: %v", err)
	}
	if !first {
		t.Fatalf("first complete should insert")
	}
	second, err := s.StoryCompleteStep(ctx, p.ID, "s1-1", grant)
	if err != nil {
		t.Fatalf("second complete: %v", err)
	}
	if second {
		t.Fatalf("second complete should be a no-op")
	}
	if calls != 1 {
		t.Fatalf("grant should run once, ran %d", calls)
	}

	steps, err := s.StoryCompletedSteps(ctx, p.ID)
	if err != nil {
		t.Fatalf("completed steps: %v", err)
	}
	if len(steps) != 1 || steps[0] != "s1-1" {
		t.Fatalf("unexpected completed steps: %v", steps)
	}
}

// 幕入场奖励标记：同一幕重复进入只发一次。
func TestStoryGrantTxIdempotent(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, err := s.CreatePlayer(ctx)
	if err != nil {
		t.Fatalf("create player: %v", err)
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer tx.Rollback()

	first, err := s.StoryGrantTx(ctx, tx, p.ID, "act1-entry-pack")
	if err != nil || !first {
		t.Fatalf("first grant: inserted=%v err=%v", first, err)
	}
	second, err := s.StoryGrantTx(ctx, tx, p.ID, "act1-entry-pack")
	if err != nil || second {
		t.Fatalf("second grant: inserted=%v err=%v", second, err)
	}
}
