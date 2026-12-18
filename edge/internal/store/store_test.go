package store

import (
	"context"
	"path/filepath"
	"testing"
)

func newTestStore(t *testing.T) *Store {
	t.Helper()
	s, err := Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

func TestCreatePlayerAndSession(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, err := s.CreatePlayer(ctx)
	if err != nil {
		t.Fatalf("create player: %v", err)
	}
	if p.ID == "" || p.RecoveryToken == "" {
		t.Fatal("player id/secret must be set")
	}
	tok, err := s.CreateSession(ctx, p.ID)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}
	got, err := s.PlayerFromSession(ctx, tok)
	if err != nil {
		t.Fatalf("player from session: %v", err)
	}
	if got.ID != p.ID {
		t.Fatalf("session resolves to wrong player")
	}
}

func TestCheckinPackLifecycle(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)

	c, err := s.CreateCheckin(ctx, p.ID, "poi-sanfang")
	if err != nil {
		t.Fatalf("create checkin: %v", err)
	}
	if c.Result != "pending" {
		t.Fatalf("checkin must start pending")
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatalf("begin tx: %v", err)
	}
	if err := s.IncrDailyUsedTx(ctx, tx, p.ID, "S"); err != nil {
		t.Fatalf("incr daily: %v", err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatalf("commit: %v", err)
	}
	used, err := s.DailyUsed(ctx, p.ID, "S")
	if err != nil || used != 1 {
		t.Fatalf("daily used = %d err = %v, want 1", used, err)
	}

	pack := &Pack{
		ID:             "pack-1",
		PlayerID:       p.ID,
		PackType:       "S",
		PoiID:          "poi-sanfang",
		Seed:           "deadbeef",
		CardIDs:        []string{"card-n-01", "card-sr-01"},
		IdempotencyKey: "ck-1",
	}
	tx2, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatalf("begin tx: %v", err)
	}
	if _, err := s.CreatePackTx(ctx, tx2, pack); err != nil {
		t.Fatalf("create pack tx: %v", err)
	}
	if err := s.UpsertPityTx(ctx, tx2, p.ID, "S", 3); err != nil {
		t.Fatalf("upsert pity: %v", err)
	}
	if err := tx2.Commit(); err != nil {
		t.Fatalf("commit: %v", err)
	}

	got, err := s.GetPack(ctx, p.ID, "pack-1")
	if err != nil {
		t.Fatalf("get pack: %v", err)
	}
	if len(got.CardIDs) != 2 || got.CardIDs[0] != "card-n-01" {
		t.Fatalf("card ids = %v", got.CardIDs)
	}

	opened, err := s.OpenPack(ctx, p.ID, "pack-1")
	if err != nil || !opened {
		t.Fatalf("open pack: opened=%v err=%v", opened, err)
	}
	// idempotent
	opened2, err := s.OpenPack(ctx, p.ID, "pack-1")
	if err != nil || opened2 {
		t.Fatalf("second open must be no-op, got opened=%v err=%v", opened2, err)
	}

	owned, err := s.OwnedCardDefs(ctx, p.ID)
	if err != nil || len(owned) != 0 {
		t.Fatalf("owned before settle: %v %v", owned, err)
	}
}

func TestSettleDustAndIdempotency(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)
	DustValueFn = func(cardDefID string) int {
		switch cardDefID {
		case "card-n-01":
			return 2
		case "card-sr-01":
			return 20
		default:
			return 0
		}
	}
	defer func() { DustValueFn = nil }()

	// seed: one pack with a new N, a new SR and a duplicate of the N (from a prior pack)
	pack := &Pack{
		ID:             "pack-x",
		PlayerID:       p.ID,
		PackType:       "S",
		PoiID:          "poi-sanfang",
		Seed:           "seed",
		CardIDs:        []string{"card-n-01", "card-sr-01"},
		IdempotencyKey: "ck-x",
	}
	tx, _ := s.DB.BeginTx(ctx, nil)
	if _, err := s.CreatePackTx(ctx, tx, pack); err != nil {
		t.Fatalf("create pack: %v", err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatalf("commit: %v", err)
	}
	// prior ownership of card-n-01 makes the settle duplicate
	prior := &Pack{
		ID:             "pack-x0",
		PlayerID:       p.ID,
		PackType:       "S",
		PoiID:          "poi-sanfang",
		Seed:           "seed0",
		CardIDs:        []string{"card-n-01"},
		IdempotencyKey: "ck-x0",
	}
	tx, _ = s.DB.BeginTx(ctx, nil)
	if _, err := s.CreatePackTx(ctx, tx, prior); err != nil {
		t.Fatalf("create prior pack: %v", err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatalf("commit: %v", err)
	}
	if _, err := s.OpenPack(ctx, p.ID, "pack-x0"); err != nil {
		t.Fatalf("open prior: %v", err)
	}
	if _, err := s.SettlePackTx(ctx, p.ID, prior); err != nil {
		t.Fatalf("settle prior: %v", err)
	}
	if _, err := s.OpenPack(ctx, p.ID, "pack-x"); err != nil {
		t.Fatalf("open: %v", err)
	}

	res, err := s.SettlePackTx(ctx, p.ID, pack)
	if err != nil {
		t.Fatalf("settle: %v", err)
	}
	if !res.Settled {
		t.Fatal("settle must report settled")
	}
	// settle only archives cards; dust is awarded by manual decompose
	if res.DustEarned != 0 {
		t.Fatalf("dust earned = %d, want 0 (manual decompose only)", res.DustEarned)
	}
	if len(res.NewCards) != 1 || len(res.Duplicates) != 1 {
		t.Fatalf("new=%d dup=%d", len(res.NewCards), len(res.Duplicates))
	}

	// manual decompose the duplicate card awards dust
	var dupID string
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id FROM user_cards WHERE player_id = ? AND pack_id = ? AND card_def_id = ?`,
		p.ID, pack.ID, "card-n-01")
	if err != nil {
		t.Fatalf("query dup: %v", err)
	}
	for rows.Next() {
		if err := rows.Scan(&dupID); err != nil {
			t.Fatalf("scan dup: %v", err)
		}
	}
	rows.Close()
	if dupID == "" {
		t.Fatal("duplicate card row missing")
	}
	if err := s.DecomposeCardTx(ctx, p.ID, &UserCard{ID: dupID, PoiID: "poi-sanfang"}, 2); err != nil {
		t.Fatalf("decompose: %v", err)
	}

	// idempotent re-settle
	res2, err := s.SettlePackTx(ctx, p.ID, pack)
	if !errIsAlreadySettled(err) {
		t.Fatalf("re-settle must return ErrAlreadySettled, got %v", err)
	}
	if res2 != nil {
		t.Fatalf("re-settle must return nil, got %v", res2)
	}

	// summary recomputes
	settled, dust, newCards, dups, err := s.SettlePackSummary(ctx, p.ID, pack)
	if err != nil || !settled || dust != 2 || len(newCards) != 1 || len(dups) != 1 {
		t.Fatalf("summary: settled=%v dust=%d new=%d dup=%d err=%v", settled, dust, len(newCards), len(dups), err)
	}

	// dust rows written per POI
	balances, err := s.ListDust(ctx, p.ID)
	if err != nil {
		t.Fatalf("list dust: %v", err)
	}
	if len(balances) != 1 || balances[0].PoiID != "poi-sanfang" || balances[0].Amount != 2 {
		t.Fatalf("dust balances = %+v", balances)
	}
}

func errIsAlreadySettled(err error) bool {
	return err == ErrAlreadySettled
}

func TestExchangePackDustRules(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)
	DustValueFn = func(cardDefID string) int {
		if cardDefID == "card-n-01" {
			return 2
		}
		return 0
	}
	defer func() { DustValueFn = nil }()

	// not enough dust
	if _, err := s.ExchangePack(ctx, p.ID, "S", "poi-sanfang", []string{"card-n-01"}); err != ErrNotEnoughDust {
		t.Fatalf("expect ErrNotEnoughDust, got %v", err)
	}

	// grant dust directly (settle no longer auto-awards dust; decompose is manual)
	// 300 (S) + 180 (A) = 480 needed
	tx, _ := s.DB.BeginTx(ctx, nil)
	for i := 0; i < 241; i++ {
		if err := s.AddDust(ctx, tx, p.ID, "poi-sanfang", 2); err != nil {
			t.Fatalf("add dust: %v", err)
		}
	}
	tx.Commit()

	// first exchange pack succeeds (S costs 300 dust)
	if _, err := s.ExchangePack(ctx, p.ID, "S", "poi-sanfang", []string{"card-n-01", "card-sr-01"}); err != nil {
		t.Fatalf("exchange after dust: %v", err)
	}
	// second exchange (A costs 180 dust) also succeeds — no monthly cap
	if _, err := s.ExchangePack(ctx, p.ID, "A", "poi-sanfang", []string{"card-n-02", "card-sr-01"}); err != nil {
		t.Fatalf("second exchange: %v", err)
	}
}

func TestWeeklyLeaderboard(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)
	pack := &Pack{
		ID: "pack-lb", PlayerID: p.ID, PackType: "S", PoiID: "poi-sanfang",
		Seed: "s", CardIDs: []string{"card-n-01"}, IdempotencyKey: "ck-lb",
	}
	tx, _ := s.DB.BeginTx(ctx, nil)
	s.CreatePackTx(ctx, tx, pack)
	tx.Commit()
	s.OpenPack(ctx, p.ID, "pack-lb")

	entries, err := s.WeeklyLeaderboard(ctx, "", 10)
	if err != nil {
		t.Fatalf("leaderboard: %v", err)
	}
	if len(entries) != 1 || entries[0].PacksOpened != 1 {
		t.Fatalf("entries = %+v", entries)
	}
	if len(entries[0].DisplayName) != 8 {
		t.Fatalf("display name must be first 8 chars, got %q", entries[0].DisplayName)
	}
}

func TestDailyCapExhaustion(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)
	// S level daily limit is 1; add two used
	tx, _ := s.DB.BeginTx(ctx, nil)
	s.IncrDailyUsedTx(ctx, tx, p.ID, "S")
	s.IncrDailyUsedTx(ctx, tx, p.ID, "S")
	tx.Commit()
	used, err := s.DailyUsed(ctx, p.ID, "S")
	if err != nil || used != 2 {
		t.Fatalf("used = %d err = %v", used, err)
	}
}

func TestOpenAndSettleAtomic(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)
	pack := &Pack{ID: "instant", PlayerID: p.ID, PackType: "S", PoiID: "poi-sanfang", Seed: "seed", CardIDs: []string{"card-n-01", "card-n-01", "card-sr-01"}, IdempotencyKey: "instant"}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.CreatePackTx(ctx, tx, pack); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if _, err = s.DB.Exec(`CREATE TRIGGER fail_card BEFORE INSERT ON user_cards WHEN NEW.card_def_id='card-sr-01' BEGIN SELECT RAISE(ABORT,'test'); END`); err != nil {
		t.Fatal(err)
	}
	if _, err = s.OpenAndSettlePack(ctx, p.ID, pack); err == nil {
		t.Fatal("expected rollback")
	}
	got, err := s.GetPack(ctx, p.ID, pack.ID)
	if err != nil || got.OpenedAt != nil {
		t.Fatal("open marker survived rollback")
	}
	if _, err = s.DB.Exec("DROP TRIGGER fail_card"); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		result, err := s.OpenAndSettlePack(ctx, p.ID, pack)
		if err != nil || !result.Settled || len(result.NewCards) != 2 || len(result.Duplicates) != 1 {
			t.Fatalf("open %d: %+v %v", i, result, err)
		}
	}
	var count int
	if err = s.DB.QueryRow("SELECT COUNT(*) FROM user_cards WHERE player_id=? AND settled=1", p.ID).Scan(&count); err != nil || count != 3 {
		t.Fatalf("card count %d, err %v", count, err)
	}
}
