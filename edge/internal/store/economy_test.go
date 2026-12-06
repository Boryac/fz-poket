package store

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"testing"
)

func addFragmentsDirect(t *testing.T, s *Store, playerID string, amount int) {
	t.Helper()
	tx, err := s.DB.Begin()
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	if err := s.AddFragmentsTx(context.Background(), tx, playerID, amount); err != nil {
		t.Fatalf("add fragments: %v", err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatalf("commit: %v", err)
	}
}

// 钱包与账本在进程重启后仍然是同一份。
func TestEconomyPersistsAcrossReopen(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "econ.db")
	ctx := context.Background()

	s1, err := Open(path)
	if err != nil {
		t.Fatalf("open first: %v", err)
	}
	p, err := s1.CreatePlayer(ctx)
	if err != nil {
		t.Fatalf("create player: %v", err)
	}
	addFragmentsDirect(t, s1, p.ID, 7)
	addDustDirect(t, s1, p.ID, 30)
	if err := s1.Close(); err != nil {
		t.Fatalf("close: %v", err)
	}

	s2, err := Open(path)
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	defer s2.Close()
	fragments, err := s2.FragmentBalance(ctx, p.ID)
	if err != nil || fragments != 7 {
		t.Fatalf("fragments after reopen = %d err=%v, want 7", fragments, err)
	}
	dust, err := s2.TotalDust(ctx, p.ID)
	if err != nil || dust != 30 {
		t.Fatalf("dust after reopen = %d err=%v, want 30", dust, err)
	}
}

func TestLedgerIdempotencyKeyOnlyAppliesOnce(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)
	addFragmentsDirect(t, s, p.ID, 10)

	tx, err := s.DB.Begin()
	if err != nil {
		t.Fatal(err)
	}
	inserted, err := s.AppendLedgerTx(ctx, tx, p.ID, CurrencyFragment, 5, "test", "request", "r1", "ledger-dup-1")
	if err != nil || !inserted {
		t.Fatalf("first append = %v err=%v", inserted, err)
	}
	inserted, err = s.AppendLedgerTx(ctx, tx, p.ID, CurrencyFragment, 5, "test", "request", "r1", "ledger-dup-1")
	if err != nil || inserted {
		t.Fatalf("second append = %v err=%v, want false", inserted, err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	entries, err := s.ListLedger(ctx, p.ID, CurrencyFragment, 10)
	if err != nil || len(entries) != 1 {
		t.Fatalf("ledger entries = %d err=%v, want 1", len(entries), err)
	}
}

func TestDecomposeToFragmentsIdempotent(t *testing.T) {
	oldDust, oldFrag, oldLimit := DustValueFn, FragmentValueFn, DailyDecomposeLimit
	DustValueFn = func(string) int { return 20 }
	FragmentValueFn = func(string) int { return 2 }
	DailyDecomposeLimit = 1000
	defer func() { DustValueFn, FragmentValueFn, DailyDecomposeLimit = oldDust, oldFrag, oldLimit }()

	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)
	insertCopies(t, s, p.ID, "card-sr-01", 3)

	res, err := s.DecomposeDuplicatesCurrencyTx(ctx, p.ID, "card-sr-01", 99, CurrencyFragment)
	if err != nil {
		t.Fatalf("decompose to fragments: %v", err)
	}
	if res.Decomposed != 2 || res.Remaining != 1 || res.FragmentsEarned != 4 || res.DustEarned != 0 {
		t.Fatalf("result = %+v, want 2/1/4 fragments", res)
	}
	balance, err := s.FragmentBalance(ctx, p.ID)
	if err != nil || balance != 4 {
		t.Fatalf("fragment balance = %d err=%v, want 4", balance, err)
	}
	if _, err := s.DecomposeDuplicatesCurrencyTx(ctx, p.ID, "card-sr-01", 1, CurrencyFragment); !errors.Is(err, ErrLastCopy) {
		t.Fatalf("second decompose err = %v, want ErrLastCopy", err)
	}
	balance, _ = s.FragmentBalance(ctx, p.ID)
	if balance != 4 {
		t.Fatalf("idempotency broken: balance = %d, want 4", balance)
	}

	entries, err := s.ListLedger(ctx, p.ID, CurrencyFragment, 20)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 2 {
		t.Fatalf("fragment ledger = %d entries, want 2 (one per decomposed copy)", len(entries))
	}
	total := 0
	for _, e := range entries {
		if e.Source != "decompose" {
			t.Fatalf("source = %q, want decompose", e.Source)
		}
		total += e.Delta
	}
	if total != 4 {
		t.Fatalf("ledger delta sum = %d, want 4", total)
	}
	// 未产生尘入账。
	if dust, _ := s.TotalDust(ctx, p.ID); dust != 0 {
		t.Fatalf("dust = %d, want 0 for fragment decompose", dust)
	}
}

func TestCZSaveFragmentMirrorDoesNotDoubleCount(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)

	raw, _ := json.Marshal(map[string]any{
		"version": 1, "lastSeenAt": 100, "postcards": []string{}, "shopLevel": 1,
		"dust": 0, "fragments": 0, "dustMerged": true, "fragmentsMerged": true,
	})
	if _, _, fragments, err := s.CZSavePutMerged(ctx, p.ID, raw, nil, nil); err != nil || fragments != 0 {
		t.Fatalf("initial put fragments = %d err=%v", fragments, err)
	}
	addFragmentsDirect(t, s, p.ID, 12)

	view, err := s.CZSaveView(ctx, p.ID)
	if err != nil {
		t.Fatalf("view: %v", err)
	}
	var data map[string]any
	_ = json.Unmarshal(view.JSON, &data)
	if got := int(data["fragments"].(float64)); got != 12 {
		t.Fatalf("view fragments = %d, want 12", got)
	}
	// 原样回传不能再次加 12。
	if _, _, fragments, err := s.CZSavePutMerged(ctx, p.ID, view.JSON, nil, nil); err != nil || fragments != 12 {
		t.Fatalf("echo put fragments = %d err=%v, want 12", fragments, err)
	}
	balance, _ := s.FragmentBalance(ctx, p.ID)
	if balance != 12 {
		t.Fatalf("balance = %d, want 12", balance)
	}
}

// 旧存档内嵌的碎片在首次读取时一次性并入共享钱包，多次读取不重复。
func TestCZSaveLegacyFragmentsMergedOnce(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)

	legacy, _ := json.Marshal(map[string]any{
		"version": 1, "lastSeenAt": 100, "postcards": []string{}, "shopLevel": 1,
		"dust": 0, "fragments": 5, "dustMerged": true,
	})
	if _, err := s.DB.ExecContext(ctx, `
		INSERT INTO cz_saves (player_id, version, json, postcards, achievements, trips, shop_level, updated_at)
		VALUES (?, 1, ?, 0, 0, 0, 1, 0)`, p.ID, string(legacy)); err != nil {
		t.Fatalf("insert legacy save: %v", err)
	}
	for i := 0; i < 3; i++ {
		view, err := s.CZSaveView(ctx, p.ID)
		if err != nil {
			t.Fatalf("view %d: %v", i, err)
		}
		var data map[string]any
		_ = json.Unmarshal(view.JSON, &data)
		if got := int(data["fragments"].(float64)); got != 5 {
			t.Fatalf("view %d fragments = %d, want 5", i, got)
		}
	}
	balance, _ := s.FragmentBalance(ctx, p.ID)
	if balance != 5 {
		t.Fatalf("legacy merge balance = %d, want 5", balance)
	}
}

// 升级迁移：旧库只有 dust 钱包和 cz_saves 内嵌碎片，迁移后账本有开账记录。
func TestMigrateEconomyAdoptsLegacyData(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)
	addDustDirect(t, s, p.ID, 40)
	legacy, _ := json.Marshal(map[string]any{
		"version": 1, "lastSeenAt": 100, "postcards": []string{}, "shopLevel": 1,
		"dust": 0, "fragments": 9,
	})
	if _, err := s.DB.ExecContext(ctx, `
		INSERT INTO cz_saves (player_id, version, json, postcards, achievements, trips, shop_level, updated_at)
		VALUES (?, 1, ?, 0, 0, 0, 1, 0)`, p.ID, string(legacy)); err != nil {
		t.Fatal(err)
	}
	// 回到升级前：清掉经济账本/钱包/迁移标记。
	for _, q := range []string{
		`DELETE FROM economy_ledger`,
		`DELETE FROM fragments`,
		`DELETE FROM schema_meta WHERE key = 'economy_v1'`,
	} {
		if _, err := s.DB.ExecContext(ctx, q); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.migrateEconomyV1(); err != nil {
		t.Fatalf("migrate economy: %v", err)
	}
	balance, _ := s.FragmentBalance(ctx, p.ID)
	if balance != 9 {
		t.Fatalf("migrated fragments = %d, want 9", balance)
	}
	entries, err := s.ListLedger(ctx, p.ID, "", 20)
	if err != nil {
		t.Fatal(err)
	}
	sources := map[string]bool{}
	sums := map[string]int{}
	for _, e := range entries {
		sources[e.Source] = true
		sums[e.Currency] += e.Delta
	}
	if !sources["migration"] {
		t.Fatalf("ledger missing migration opening entry: %+v", entries)
	}
	// 账本按币种求和必须等于钱包余额（旧数据对账）。
	dust, _ := s.TotalDust(ctx, p.ID)
	if sums[CurrencyDust] != dust || sums[CurrencyFragment] != 9 {
		t.Fatalf("ledger sums = %+v, wallets dust=%d fragment=9", sums, dust)
	}
	// 再跑一次迁移不能重复加碎片。
	if err := s.migrateEconomyV1(); err != nil {
		t.Fatal(err)
	}
	balance, _ = s.FragmentBalance(ctx, p.ID)
	if balance != 9 {
		t.Fatalf("second migration inflated fragments to %d", balance)
	}
}
