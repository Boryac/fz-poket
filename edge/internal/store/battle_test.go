package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"path/filepath"
	"testing"
	"time"
)

func addTestCard(t *testing.T, s *Store, playerID, cardDefID, id string) {
	t.Helper()
	_, err := s.DB.Exec(
		`INSERT INTO user_cards (id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled)
		 VALUES (?, ?, NULL, ?, 'poi-sanfang', ?, 'pack', 1, 1)`,
		id, playerID, cardDefID, time.Now().Unix(),
	)
	if err != nil {
		t.Fatalf("add card %s: %v", id, err)
	}
}

func testBattleMatch() *BattleMatch {
	return &BattleMatch{
		ID:         "battle-test-1",
		PlayerA:    "pa",
		PlayerB:    "pb",
		NameA:      "甲",
		NameB:      "乙",
		CharacterA: "rongrong",
		CharacterB: "yuwan",
		StakeA:     []BattleStakeCard{{CardDefID: "card-sr-01", Copies: 1}},
		StakeB:     []BattleStakeCard{{CardDefID: "card-sr-01", Copies: 1}},
		CreatedAt:  time.Now().Unix(),
	}
}

func TestBattleStakeAndSettlement(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p1, _ := s.CreatePlayer(ctx)
	p2, _ := s.CreatePlayer(ctx)
	addTestCard(t, s, p1.ID, "card-sr-01", "uc-a-1")
	addTestCard(t, s, p1.ID, "card-sr-01", "uc-a-2")
	addTestCard(t, s, p2.ID, "card-sr-01", "uc-b-1")
	addTestCard(t, s, p2.ID, "card-sr-01", "uc-b-2")

	m := testBattleMatch()
	m.PlayerA, m.PlayerB = p1.ID, p2.ID
	if err := s.CreateBattleMatch(ctx, m); err != nil {
		t.Fatal(err)
	}
	if err := s.ReserveBattleStakes(ctx, m.ID, p1.ID, m.StakeA); err != nil {
		t.Fatal(err)
	}
	if err := s.ReserveBattleStakes(ctx, m.ID, p2.ID, m.StakeB); err != nil {
		t.Fatal(err)
	}
	locked, err := s.CardLockedInBattle(ctx, "uc-a-1")
	if err != nil || !locked {
		t.Fatalf("card should be locked: %v %v", locked, err)
	}

	err = s.SettleBattle(ctx, BattleSettlement{
		MatchID:    m.ID,
		Status:     "settled",
		WinnerID:   p1.ID,
		ScoreA:     6,
		ScoreB:     3,
		RoundsJSON: `[{"round":1,"scores":[6,3]}]`,
		Rewards:    []BattleRewardCard{{CardDefID: "card-r-01", PoiID: "poi-sanfang", Rarity: "R"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	// Loser loses one SR copy, winner keeps both, winner gains one R card.
	var p1SR, p2SR, p1R int
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM user_cards WHERE player_id=? AND card_def_id='card-sr-01'`, p1.ID).Scan(&p1SR)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM user_cards WHERE player_id=? AND card_def_id='card-sr-01'`, p2.ID).Scan(&p2SR)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM user_cards WHERE player_id=? AND card_def_id='card-r-01'`, p1.ID).Scan(&p1R)
	if p1SR != 2 || p2SR != 1 || p1R != 1 {
		t.Fatalf("counts after settle: p1SR=%d p2SR=%d p1R=%d", p1SR, p2SR, p1R)
	}
	var stakes int
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM battle_stakes WHERE match_id=?`, m.ID).Scan(&stakes)
	if stakes != 0 {
		t.Fatalf("battle stakes not released: %d", stakes)
	}

	// Idempotent settlement must not add a second reward.
	if err := s.SettleBattle(ctx, BattleSettlement{MatchID: m.ID, Status: "settled", WinnerID: p1.ID, Rewards: []BattleRewardCard{{CardDefID: "card-r-01", PoiID: "poi-sanfang"}}}); err != nil {
		t.Fatal(err)
	}
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM user_cards WHERE player_id=? AND card_def_id='card-r-01'`, p1.ID).Scan(&p1R)
	if p1R != 1 {
		t.Fatalf("idempotent settle duplicated reward: %d", p1R)
	}
}

func TestBattleDrawReturnsStakes(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p1, _ := s.CreatePlayer(ctx)
	p2, _ := s.CreatePlayer(ctx)
	addTestCard(t, s, p1.ID, "card-sr-01", "uc-a-1")
	addTestCard(t, s, p2.ID, "card-sr-01", "uc-b-1")
	m := testBattleMatch()
	m.PlayerA, m.PlayerB = p1.ID, p2.ID
	if err := s.CreateBattleMatch(ctx, m); err != nil {
		t.Fatal(err)
	}
	if err := s.ReserveBattleStakes(ctx, m.ID, p1.ID, m.StakeA); err != nil {
		t.Fatal(err)
	}
	if err := s.ReserveBattleStakes(ctx, m.ID, p2.ID, m.StakeB); err != nil {
		t.Fatal(err)
	}
	if err := s.SettleBattle(ctx, BattleSettlement{MatchID: m.ID, Status: "draw", ScoreA: 3, ScoreB: 3, RoundsJSON: `[]`}); err != nil {
		t.Fatal(err)
	}
	var p1SR, p2SR int
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM user_cards WHERE player_id=?`, p1.ID).Scan(&p1SR)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM user_cards WHERE player_id=?`, p2.ID).Scan(&p2SR)
	if p1SR != 1 || p2SR != 1 {
		t.Fatalf("draw must return stakes: p1=%d p2=%d", p1SR, p2SR)
	}
}

func TestBattleReserveRejectsInsufficientCopies(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)
	m := testBattleMatch()
	m.PlayerA, m.PlayerB = p.ID, "other"
	if err := s.CreateBattleMatch(ctx, m); err != nil {
		t.Fatal(err)
	}
	err := s.ReserveBattleStakes(ctx, m.ID, p.ID, []BattleStakeCard{{CardDefID: "card-sr-01", Copies: 3}})
	if !errors.Is(err, ErrNotEnoughBattleCards) {
		t.Fatalf("want ErrNotEnoughBattleCards, got %v", err)
	}
}

// P1-16：旧库的 battle_matches.round / end_reason 死字段在迁移后被删除，
// 且新对局仍可正常创建与结算。
func TestMigrateDropsBattleDeadColumns(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "old.db")

	// 构造带死字段的旧库。
	old, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	oldStmt := `CREATE TABLE battle_matches (
		id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'playing',
		round INTEGER NOT NULL DEFAULT 1, player_a TEXT NOT NULL, player_b TEXT NOT NULL,
		name_a TEXT NOT NULL DEFAULT '', name_b TEXT NOT NULL DEFAULT '',
		character_a TEXT NOT NULL, character_b TEXT NOT NULL,
		stake_a_json TEXT NOT NULL DEFAULT '[]', stake_b_json TEXT NOT NULL DEFAULT '[]',
		score_a INTEGER NOT NULL DEFAULT 0, score_b INTEGER NOT NULL DEFAULT 0,
		winner TEXT, end_reason TEXT NOT NULL DEFAULT '',
		rounds_json TEXT NOT NULL DEFAULT '[]', rewards_json TEXT NOT NULL DEFAULT '[]',
		created_at INTEGER NOT NULL, finished_at INTEGER
	)`
	if _, err := old.Exec(oldStmt); err != nil {
		t.Fatal(err)
	}
	if err := old.Close(); err != nil {
		t.Fatal(err)
	}

	s, err := Open(path)
	if err != nil {
		t.Fatalf("open with migration: %v", err)
	}
	defer s.Close()

	rows, err := s.DB.Query(`PRAGMA table_info(battle_matches)`)
	if err != nil {
		t.Fatal(err)
	}
	names := map[string]bool{}
	for rows.Next() {
		var cid, notNull, pk int
		var name, ctype string
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &ctype, &notNull, &dflt, &pk); err != nil {
			rows.Close()
			t.Fatal(err)
		}
		names[name] = true
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		t.Fatal(err)
	}
	rows.Close()
	if names["round"] || names["end_reason"] {
		t.Fatalf("死字段未删除: round=%v end_reason=%v", names["round"], names["end_reason"])
	}

	// 迁移后新对局仍可创建与落库。
	ctx := context.Background()
	m := testBattleMatch()
	if err := s.CreateBattleMatch(ctx, m); err != nil {
		t.Fatalf("create match after migration: %v", err)
	}
	if err := s.SettleBattle(ctx, BattleSettlement{
		MatchID: m.ID, Status: "settled", WinnerID: m.PlayerA,
		ScoreA: 2, ScoreB: 0, RoundsJSON: `[{"round":1,"scores":[2,0]}]`,
	}); err != nil {
		t.Fatalf("settle after migration: %v", err)
	}
}

// P1-22：进程级重启一致性——钱包、图鉴、对战赌注、菜总进度 reopen 后一致。
func TestProcessReopenKeepsWalletCardsStakesAndCZProgress(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "reopen.db")
	ctx := context.Background()

	s1, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	p, _ := s1.CreatePlayer(ctx)
	addDustDirect(t, s1, p.ID, 120)
	addFragmentsDirect(t, s1, p.ID, 7)
	insertCopies(t, s1, p.ID, "card-sr-01", 3)
	// insertCopies 走 InsertUserCard（settled=0）；对战下注需要已结算副本。
	if _, err := s1.DB.ExecContext(ctx,
		`UPDATE user_cards SET settled = 1 WHERE player_id = ? AND card_def_id = ?`, p.ID, "card-sr-01"); err != nil {
		t.Fatal(err)
	}

	// 对战赌注：锁定一张副本。
	m := testBattleMatch()
	m.PlayerA = p.ID
	m.PlayerB = p.ID
	if err := s1.CreateBattleMatch(ctx, m); err != nil {
		t.Fatal(err)
	}
	if err := s1.ReserveBattleStakes(ctx, m.ID, p.ID, []BattleStakeCard{{CardDefID: "card-sr-01", Copies: 1}}); err != nil {
		t.Fatal(err)
	}

	// 菜总进度：存档含明信片。
	raw, _ := json.Marshal(map[string]any{
		"version": 1, "lastSeenAt": 1, "postcards": []string{"postcard-n-01"},
		"shopLevel": 1, "dust": 0, "fragments": 0,
	})
	if _, _, _, err := s1.CZSavePutMerged(ctx, p.ID, raw, nil, nil); err != nil {
		t.Fatal(err)
	}
	if err := s1.Close(); err != nil {
		t.Fatal(err)
	}

	// 重新打开（等价进程重启，含迁移与 ResetBattleSessions）。
	s2, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s2.Close()

	if n, _ := s2.FragmentBalance(ctx, p.ID); n != 7 {
		t.Fatalf("reopen fragments = %d, want 7", n)
	}
	if n, _ := s2.TotalDust(ctx, p.ID); n != 120 {
		t.Fatalf("reopen dust = %d, want 120", n)
	}
	owned, _ := s2.OwnedCardDefs(ctx, p.ID)
	if owned["card-sr-01"] != 3 {
		t.Fatalf("reopen cards = %v, want card-sr-01 ×3", owned)
	}
	var stakes int
	if err := s2.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM battle_stakes WHERE match_id = ?`, m.ID).Scan(&stakes); err != nil {
		t.Fatal(err)
	}
	// 进程重启时 ResetBattleSessions 释放在途赌注：赌注一致地被清空、对局置为 abandoned，
	// 卡不受影响（赌注卡仍可再次使用）。
	if stakes != 0 {
		t.Fatalf("reopen battle_stakes = %d, want 0（重启释放在途赌注）", stakes)
	}
	var status string
	if err := s2.DB.QueryRowContext(ctx, `SELECT status FROM battle_matches WHERE id = ?`, m.ID).Scan(&status); err != nil {
		t.Fatal(err)
	}
	if status != "abandoned" {
		t.Fatalf("reopen match status = %q, want abandoned", status)
	}
	data, _, err := s2.CZSaveMap(ctx, p.ID)
	if err != nil {
		t.Fatal(err)
	}
	postcards, _ := data["postcards"].([]any)
	if len(postcards) != 1 || postcards[0] != "postcard-n-01" {
		t.Fatalf("reopen cz postcards = %v, want [postcard-n-01]", postcards)
	}
}
