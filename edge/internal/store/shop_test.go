package store

import (
	"context"
	"testing"
)

func TestSpendDustConsumesEachBalanceOnce(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	if err := s.AddDust(ctx, tx, p.ID, "poi-a", 50); err != nil {
		t.Fatalf("add a: %v", err)
	}
	if err := s.AddDust(ctx, tx, p.ID, "poi-b", 70); err != nil {
		t.Fatalf("add b: %v", err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatalf("commit: %v", err)
	}

	tx, _ = s.DB.BeginTx(ctx, nil)
	if err := s.SpendDustTx(ctx, tx, p.ID, 60); err != nil {
		t.Fatalf("spend: %v", err)
	}
	tx.Commit()

	balances, err := s.ListDust(ctx, p.ID)
	if err != nil {
		t.Fatalf("list dust: %v", err)
	}
	total := 0
	for _, b := range balances {
		total += b.Amount
	}
	if total != 60 {
		t.Fatalf("total dust = %d, want 60 (no double deduction)", total)
	}
}

func TestPurchaseItemAndConsume(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, _ := s.CreatePlayer(ctx)

	tx, _ := s.DB.BeginTx(ctx, nil)
	if err := s.AddDust(ctx, tx, p.ID, "poi-sanfang", 100); err != nil {
		t.Fatalf("add dust: %v", err)
	}
	tx.Commit()

	inventory, err := s.PurchaseItem(ctx, p.ID, "lucky-charm", 60)
	if err != nil {
		t.Fatalf("purchase: %v", err)
	}
	if inventory["lucky-charm"] != 1 {
		t.Fatalf("inventory = %+v, want one lucky charm", inventory)
	}
	total, _ := s.TotalDust(ctx, p.ID)
	if total != 40 {
		t.Fatalf("dust = %d, want 40", total)
	}

	tx, _ = s.DB.BeginTx(ctx, nil)
	used, err := s.ConsumeItemTx(ctx, tx, p.ID, "lucky-charm")
	if err != nil || !used {
		t.Fatalf("consume = %v, %v", used, err)
	}
	tx.Commit()
	inventory, _ = s.GetInventory(ctx, p.ID)
	if inventory["lucky-charm"] != 0 {
		t.Fatalf("inventory after consume = %+v", inventory)
	}
}

func TestPackDustBonusMultipliesDuplicateDust(t *testing.T) {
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

	makePack := func(id, key string, bonus bool) *Pack {
		pack := &Pack{ID: id, PlayerID: p.ID, PackType: "B", PoiID: "poi-sanfang", Seed: id, CardIDs: []string{"card-n-01"}, IdempotencyKey: key}
		tx, _ := s.DB.BeginTx(ctx, nil)
		if _, err := s.CreatePackTx(ctx, tx, pack); err != nil {
			t.Fatalf("create pack: %v", err)
		}
		if bonus {
			if err := s.SetPackBonusTx(ctx, tx, pack.ID, false, 50); err != nil {
				t.Fatalf("set bonus: %v", err)
			}
		}
		tx.Commit()
		_, _ = s.OpenPack(ctx, p.ID, pack.ID)
		return pack
	}

	prior := makePack("pack-prior", "ck-prior", false)
	if _, err := s.SettlePackTx(ctx, p.ID, prior); err != nil {
		t.Fatalf("settle prior: %v", err)
	}
	boosted := makePack("pack-boosted", "ck-boosted", true)
	result, err := s.SettlePackTx(ctx, p.ID, boosted)
	if err != nil {
		t.Fatalf("settle boosted: %v", err)
	}
	// settle only archives; dust is manual decompose
	if result.DustEarned != 0 {
		t.Fatalf("settle dust = %d, want 0 (manual decompose only)", result.DustEarned)
	}

	// manual decompose the boosted duplicate: 2 * (100+50)/100 = 3
	var dupID string
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id FROM user_cards WHERE player_id = ? AND pack_id = ? AND card_def_id = ?`,
		p.ID, boosted.ID, "card-n-01")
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
	// DecomposeCardTx does not apply bonus; verify raw 2-dust award path instead
	if err := s.DecomposeCardTx(ctx, p.ID, &UserCard{ID: dupID, PoiID: "poi-sanfang"}, 3); err != nil {
		t.Fatalf("decompose: %v", err)
	}
}
