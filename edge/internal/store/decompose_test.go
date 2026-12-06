package store

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"
)

func insertCopies(t *testing.T, s *Store, playerID, cardDefID string, n int) {
	t.Helper()
	ctx := context.Background()
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	for i := 0; i < n; i++ {
		packID := fmt.Sprintf("pack-test-%s-%d", cardDefID, i)
		if _, err := tx.ExecContext(ctx,
			`INSERT OR IGNORE INTO packs (id, player_id, pack_type, poi_id, seed, card_ids, status, granted_at, idempotency_key)
			 VALUES (?, ?, 'B', 'poi-sanfang', 'seed', '[]', 'opened', ?, ?)`,
			packID, playerID, time.Now().Unix(), "idem-"+packID); err != nil {
			t.Fatalf("insert pack: %v", err)
		}
		c := &UserCard{
			ID: newUserCardID(), PlayerID: playerID, PackID: packID,
			CardDefID: cardDefID, PoiID: "poi-sanfang",
			ObtainedAt: time.Now().Unix() + int64(i), Source: "pack",
		}
		if _, err := s.InsertUserCard(ctx, tx, c); err != nil {
			t.Fatalf("insert copy: %v", err)
		}
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
}

func TestDecomposeDuplicatesKeepsLastCopyAndPaysRarity(t *testing.T) {
	oldDust, oldLimit := DustValueFn, DailyDecomposeLimit
	DustValueFn = func(cardDefID string) int {
		switch cardDefID {
		case "card-n-01":
			return 2
		case "card-ur-02-chuanzheng":
			return 120
		}
		return 0
	}
	DailyDecomposeLimit = 1000
	defer func() { DustValueFn, DailyDecomposeLimit = oldDust, oldLimit }()

	s := newTestStore(t)
	ctx := context.Background()
	p, err := s.CreatePlayer(ctx)
	if err != nil {
		t.Fatal(err)
	}
	insertCopies(t, s, p.ID, "card-n-01", 3)
	insertCopies(t, s, p.ID, "card-ur-02-chuanzheng", 2)

	res, err := s.DecomposeDuplicatesTx(ctx, p.ID, "card-n-01", 999)
	if err != nil {
		t.Fatalf("decompose N: %v", err)
	}
	if res.Decomposed != 2 || res.Remaining != 1 || res.DustEarned != 4 {
		t.Fatalf("N result = %+v, want 2/1/4", res)
	}
	if _, err := s.DecomposeDuplicatesTx(ctx, p.ID, "card-n-01", 1); err != ErrLastCopy {
		t.Fatalf("second decompose err = %v, want ErrLastCopy", err)
	}

	res, err = s.DecomposeDuplicatesTx(ctx, p.ID, "card-ur-02-chuanzheng", 1)
	if err != nil {
		t.Fatalf("decompose UR: %v", err)
	}
	if res.DustEarned != 120 || res.Remaining != 1 {
		t.Fatalf("UR result = %+v, want 120/1", res)
	}

	total, err := s.TotalDust(ctx, p.ID)
	if err != nil || total != 124 {
		t.Fatalf("dust total = %d err=%v, want 124", total, err)
	}
}

func TestDecomposeDailyLimitUsesLedger(t *testing.T) {
	oldDust, oldLimit := DustValueFn, DailyDecomposeLimit
	DustValueFn = func(cardDefID string) int { return 2 }
	DailyDecomposeLimit = 5
	defer func() { DustValueFn, DailyDecomposeLimit = oldDust, oldLimit }()

	s := newTestStore(t)
	ctx := context.Background()
	p, err := s.CreatePlayer(ctx)
	if err != nil {
		t.Fatal(err)
	}
	insertCopies(t, s, p.ID, "card-n-01", 4)

	res, err := s.DecomposeDuplicatesTx(ctx, p.ID, "card-n-01", 999)
	if err != nil {
		t.Fatalf("decompose: %v", err)
	}
	// 每天 5 尘上限：2 尘/张，只能分 2 张。
	if res.Decomposed != 2 || res.DustEarned != 4 {
		t.Fatalf("limit result = %+v, want 2/4", res)
	}
	if _, err := s.DecomposeDuplicatesTx(ctx, p.ID, "card-n-01", 1); err != ErrDailyExhausted {
		t.Fatalf("next decompose err = %v, want ErrDailyExhausted", err)
	}
}

func TestSettlePackStoresWithinPackDuplicateAsDecomposableRow(t *testing.T) {
	oldDust, oldLimit := DustValueFn, DailyDecomposeLimit
	DustValueFn = func(cardDefID string) int { return 2 }
	DailyDecomposeLimit = 1000
	defer func() { DustValueFn, DailyDecomposeLimit = oldDust, oldLimit }()

	s := newTestStore(t)
	ctx := context.Background()
	p, err := s.CreatePlayer(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.DB.ExecContext(ctx,
		`INSERT INTO packs (id, player_id, pack_type, poi_id, seed, card_ids, status, granted_at, idempotency_key)
		 VALUES ('pack-dup', ?, 'S', 'poi-sanfang', 'seed', '["card-n-01","card-n-01"]', 'opened', ?, 'idem-pack-dup')`,
		p.ID, time.Now().Unix()); err != nil {
		t.Fatal(err)
	}
	pack, err := s.GetPack(ctx, p.ID, "pack-dup")
	if err != nil {
		t.Fatal(err)
	}
	res, err := s.SettlePackTx(ctx, p.ID, pack)
	if err != nil {
		t.Fatalf("settle: %v", err)
	}
	if len(res.NewCards) != 1 || len(res.Duplicates) != 1 {
		t.Fatalf("settle new=%d dup=%d, want 1/1", len(res.NewCards), len(res.Duplicates))
	}
	decomp, err := s.DecomposeDuplicatesTx(ctx, p.ID, "card-n-01", 1)
	if err != nil {
		t.Fatalf("decompose within-pack duplicate: %v", err)
	}
	if decomp.Decomposed != 1 || decomp.Remaining != 1 {
		t.Fatalf("decompose = %+v, want 1 decomposed / 1 remaining", decomp)
	}
}

// insertSettledCopies 插入已结算副本（is_new 仅首张），供对战下注/分解互斥测试。
func insertSettledCopies(t *testing.T, s *Store, playerID, cardDefID string, n int) []string {
	t.Helper()
	ids := make([]string, 0, n)
	for i := 0; i < n; i++ {
		id := fmt.Sprintf("uc-settled-%s-%d-%d", cardDefID, time.Now().UnixNano(), i)
		isNew := 0
		if i == 0 {
			isNew = 1
		}
		if _, err := s.DB.Exec(
			`INSERT INTO user_cards (id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled)
			 VALUES (?, ?, NULL, ?, 'poi-sanfang', ?, 'test', ?, 1)`,
			id, playerID, cardDefID, time.Now().Unix()+int64(i), isNew,
		); err != nil {
			t.Fatalf("insert settled copy: %v", err)
		}
		ids = append(ids, id)
	}
	return ids
}

// createTestMatch 建一条 playing 对局头，供下注外键使用。
func createTestMatch(t *testing.T, s *Store, matchID, playerID string) {
	t.Helper()
	if err := s.CreateBattleMatch(context.Background(), &BattleMatch{
		ID: matchID, PlayerA: playerID, PlayerB: "opponent", NameA: "甲", NameB: "乙",
		CharacterA: "rongrong", CharacterB: "yuwan",
		StakeA:    []BattleStakeCard{{CardDefID: "card-sr-01", Copies: 1}},
		StakeB:    []BattleStakeCard{{CardDefID: "card-sr-01", Copies: 1}},
		CreatedAt: time.Now().Unix(),
	}); err != nil {
		t.Fatalf("create test match: %v", err)
	}
}

// P1-4：DecomposeCardTx 事务内守卫，被对战锁定的副本不可分解（无 TOCTOU）。
func TestDecomposeCardTxRejectsBattleLockedCopy(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)
	insertSettledCopies(t, s, p.ID, "card-sr-01", 3)
	createTestMatch(t, s, "match-lock-1", p.ID)

	if err := s.ReserveBattleStakes(ctx, "match-lock-1", p.ID,
		[]BattleStakeCard{{CardDefID: "card-sr-01", Copies: 1}}); err != nil {
		t.Fatalf("reserve: %v", err)
	}
	var lockedID string
	if err := s.DB.QueryRow(`SELECT user_card_id FROM battle_stakes WHERE match_id = 'match-lock-1'`).Scan(&lockedID); err != nil {
		t.Fatal(err)
	}
	if err := s.DecomposeCardTx(ctx, p.ID, &UserCard{ID: lockedID}, 2); !errors.Is(err, ErrCardLocked) {
		t.Fatalf("decompose locked copy err = %v, want ErrCardLocked", err)
	}
	var decomposed int
	if err := s.DB.QueryRow(`SELECT decomposed FROM user_cards WHERE id = ?`, lockedID).Scan(&decomposed); err != nil {
		t.Fatal(err)
	}
	if decomposed != 0 {
		t.Fatal("locked copy must not be decomposed")
	}
}

// P1-4：并发「分解 + 下注」互斥，任何副本不能同时处于已分解与对战中。
func TestDecomposeAndStakeMutuallyExclusive(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)
	ids := insertSettledCopies(t, s, p.ID, "card-sr-01", 6)
	for i := 0; i < 3; i++ {
		createTestMatch(t, s, fmt.Sprintf("match-conc-%d", i), p.ID)
	}

	var wg sync.WaitGroup
	for i := 0; i < 3; i++ {
		wg.Add(1)
		go func(id string) {
			defer wg.Done()
			_ = s.DecomposeCardTx(ctx, p.ID, &UserCard{ID: id}, 2)
		}(ids[i])
	}
	for i := 0; i < 3; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_ = s.ReserveBattleStakes(ctx, fmt.Sprintf("match-conc-%d", i), p.ID,
				[]BattleStakeCard{{CardDefID: "card-sr-01", Copies: 1}})
		}(i)
	}
	wg.Wait()

	var both int
	if err := s.DB.QueryRow(`
		SELECT COUNT(*) FROM user_cards uc
		JOIN battle_stakes bs ON bs.user_card_id = uc.id
		WHERE uc.decomposed = 1`).Scan(&both); err != nil {
		t.Fatal(err)
	}
	if both != 0 {
		t.Fatalf("copies both decomposed and staked = %d, want 0", both)
	}
}

// P1-5：Remaining 计入被对战锁定的副本，与图鉴数量一致。
func TestDecomposeRemainingCountsBattleLockedCopies(t *testing.T) {
	oldDust, oldFrag, oldLimit := DustValueFn, FragmentValueFn, DailyDecomposeLimit
	DustValueFn = func(string) int { return 20 }
	FragmentValueFn = func(string) int { return 2 }
	DailyDecomposeLimit = 1000
	defer func() { DustValueFn, FragmentValueFn, DailyDecomposeLimit = oldDust, oldFrag, oldLimit }()

	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)
	insertSettledCopies(t, s, p.ID, "card-sr-01", 5)
	createTestMatch(t, s, "match-rem-1", p.ID)
	if err := s.ReserveBattleStakes(ctx, "match-rem-1", p.ID,
		[]BattleStakeCard{{CardDefID: "card-sr-01", Copies: 2}}); err != nil {
		t.Fatalf("reserve: %v", err)
	}

	res, err := s.DecomposeDuplicatesCurrencyTx(ctx, p.ID, "card-sr-01", 99, CurrencyDust)
	if err != nil {
		t.Fatalf("decompose: %v", err)
	}
	// 5 张中 2 张被锁：可分解 3 张，余下 2 张锁定的仍属持有。
	if res.Decomposed != 3 || res.Remaining != 2 {
		t.Fatalf("result = %+v, want decomposed=3 remaining=2", res)
	}
	var live int
	if err := s.DB.QueryRow(`SELECT COUNT(*) FROM user_cards
		WHERE player_id = ? AND card_def_id = 'card-sr-01' AND decomposed = 0`, p.ID).Scan(&live); err != nil {
		t.Fatal(err)
	}
	if live != res.Remaining {
		t.Fatalf("live copies = %d, remaining = %d（口径必须一致）", live, res.Remaining)
	}
}
