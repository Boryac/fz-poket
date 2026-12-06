package store

import (
	"context"
	"encoding/json"
	"testing"
)

func addDustDirect(t *testing.T, s *Store, playerID string, amount int) {
	t.Helper()
	tx, err := s.DB.Begin()
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	if err := s.AddDust(context.Background(), tx, playerID, CZDustPOI, amount); err != nil {
		t.Fatalf("add dust: %v", err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatalf("commit: %v", err)
	}
}

func spendDustDirect(t *testing.T, s *Store, playerID string, amount int) {
	t.Helper()
	tx, err := s.DB.Begin()
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	if err := s.SpendDustTx(context.Background(), tx, playerID, amount); err != nil {
		t.Fatalf("spend dust: %v", err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatalf("commit: %v", err)
	}
}

func intPtr(v int) *int { return &v }

func czRaw(t *testing.T, dust int, merged bool) []byte {
	t.Helper()
	raw, err := json.Marshal(map[string]any{
		"version":    1,
		"lastSeenAt": 100,
		"postcards":  []string{},
		"shopLevel":  1,
		"dust":       dust,
		"dustMerged": merged,
		"stats":      map[string]any{"trips": 0},
	})
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

// 主程序先赚 50 → 菜总会话读到 50 → 菜总原样 PUT 回去，不能把 50 再加一次。
func TestCZSaveDustMirrorDoesNotDoubleCount(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, err := s.CreatePlayer(ctx)
	if err != nil {
		t.Fatal(err)
	}

	if _, _, _, err := s.CZSavePutMerged(ctx, p.ID, czRaw(t, 0, true), nil, nil); err != nil {
		t.Fatalf("initial put: %v", err)
	}
	addDustDirect(t, s, p.ID, 50)

	view, err := s.CZSaveView(ctx, p.ID)
	if err != nil {
		t.Fatalf("view: %v", err)
	}
	var data map[string]any
	if err := json.Unmarshal(view.JSON, &data); err != nil {
		t.Fatal(err)
	}
	if got := int(data["dust"].(float64)); got != 50 {
		t.Fatalf("view dust = %d, want 50", got)
	}

	// 客户端把会话拿到的 50 原样上传，差分必须是 0。
	if _, total, _, err := s.CZSavePutMerged(ctx, p.ID, view.JSON, nil, nil); err != nil {
		t.Fatalf("put view: %v", err)
	} else if total != 50 {
		t.Fatalf("total after echo = %d, want 50", total)
	}

	total, err := s.TotalDust(ctx, p.ID)
	if err != nil || total != 50 {
		t.Fatalf("wallet total = %d err=%v, want 50", total, err)
	}

	view2, err := s.CZSaveView(ctx, p.ID)
	if err != nil {
		t.Fatalf("view2: %v", err)
	}
	if err := json.Unmarshal(view2.JSON, &data); err != nil {
		t.Fatal(err)
	}
	if got := int(data["dust"].(float64)); got != 50 {
		t.Fatalf("view2 dust = %d, want 50", got)
	}
}

// 主程序扣费后，滞后的 iframe 用旧存档 PUT 不能把已花掉的余额记回。
func TestCZSaveStaleClientDoesNotRecreditSpentDust(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, err := s.CreatePlayer(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, total, _, err := s.CZSavePutMerged(ctx, p.ID, czRaw(t, 100, true), intPtr(0), nil); err != nil || total != 100 {
		t.Fatalf("initial put total=%d err=%v, want 100", total, err)
	}
	spendDustDirect(t, s, p.ID, 60)

	// 客户端仍持有旧值 100 并以 base=100 上传：收入差分为 0，不能补回 60。
	if _, total, _, err := s.CZSavePutMerged(ctx, p.ID, czRaw(t, 100, true), intPtr(100), nil); err != nil {
		t.Fatalf("stale put: %v", err)
	} else if total != 40 {
		t.Fatalf("stale put total=%d, want 40", total)
	}

	// 客户端之后真实赚了 30：incoming 130 − base 100 = +30，余额 40+30=70。
	if _, total, _, err := s.CZSavePutMerged(ctx, p.ID, czRaw(t, 130, true), intPtr(100), nil); err != nil {
		t.Fatalf("earn put: %v", err)
	} else if total != 70 {
		t.Fatalf("earn put total=%d, want 70", total)
	}
}

// 旧档首次读取把存档内 dust 一次性并入共享钱包，多次读取不重复合并。
func TestCZSaveLegacyDustMergedOnce(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	p, err := s.CreatePlayer(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := s.CZSavePutMerged(ctx, p.ID, czRaw(t, 7, false), nil, nil); err != nil {
		t.Fatalf("initial put: %v", err)
	}
	for i := 0; i < 2; i++ {
		view, err := s.CZSaveView(ctx, p.ID)
		if err != nil {
			t.Fatalf("view %d: %v", i, err)
		}
		var data map[string]any
		if err := json.Unmarshal(view.JSON, &data); err != nil {
			t.Fatal(err)
		}
		if got := int(data["dust"].(float64)); got != 7 {
			t.Fatalf("view %d dust = %d, want 7", i, got)
		}
	}
	total, err := s.TotalDust(ctx, p.ID)
	if err != nil || total != 7 {
		t.Fatalf("wallet total = %d err=%v, want 7", total, err)
	}
}
