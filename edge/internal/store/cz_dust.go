package store

// 菜总尘与主程序坊巷尘合并为同一钱包：
//   dust 表是唯一真相，cz_saves.json 里的 dust 只是最近一次同步的镜像。
// 客户端本地加减尘后，PUT 存档用 incoming.dust - stored.dust 的差分落库；
// 旧存档首次读取时把其中的 dust 一次性并入钱包（dustMerged 标记防重复）。

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

// CZDustPOI 是菜总与主程序共用的坊巷尘入账口袋。
const CZDustPOI = "poi-sanfang"

func totalDustTx(ctx context.Context, tx *sql.Tx, playerID string) (int, error) {
	var total int
	err := tx.QueryRowContext(ctx,
		`SELECT COALESCE(SUM(amount), 0) FROM dust WHERE player_id = ?`, playerID).Scan(&total)
	return total, err
}

// mergeStoredDustTx folds a pre-merge save's dust into the shared wallet once.
// The caller's data map is marked even when the balance is zero so the
// migration never runs twice.
func (s *Store) mergeStoredDustTx(ctx context.Context, tx *sql.Tx, playerID string, data map[string]any) error {
	if merged, _ := data["dustMerged"].(bool); merged {
		return nil
	}
	if dust := czInt(data["dust"]); dust > 0 {
		if err := s.AddDust(ctx, tx, playerID, CZDustPOI, dust); err != nil {
			return err
		}
	}
	data["dustMerged"] = true
	return nil
}

// CZSaveView returns the save with dust mirrored from the shared wallet.
// A pre-merge save is upgraded once and persisted; later reads only override
// the returned copy (the stored value stays the delta baseline for PUT).
func (s *Store) CZSaveView(ctx context.Context, playerID string) (*CZSave, error) {
	row, err := s.CZSave(ctx, playerID)
	if err != nil {
		return nil, err
	}
	data, err := czParse(row.JSON)
	if err != nil {
		return nil, err
	}
	if merged, _ := data["dustMerged"].(bool); !merged {
		tx, err := s.DB.BeginTx(ctx, nil)
		if err != nil {
			return nil, err
		}
		defer tx.Rollback()
		if err := s.mergeStoredDustTx(ctx, tx, playerID, data); err != nil {
			return nil, err
		}
		total, err := totalDustTx(ctx, tx, playerID)
		if err != nil {
			return nil, err
		}
		data["dust"] = total
		raw, err := json.Marshal(data)
		if err != nil {
			return nil, err
		}
		version := row.Version + 1
		if _, err := tx.ExecContext(ctx,
			`UPDATE cz_saves SET json = ?, version = ?, updated_at = ? WHERE player_id = ?`,
			string(raw), version, time.Now().UnixMilli(), playerID); err != nil {
			return nil, err
		}
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		row.Version, row.JSON = version, raw
		return row, nil
	}

	total, err := s.TotalDust(ctx, playerID)
	if err != nil {
		return nil, err
	}
	if czInt(data["dust"]) != total {
		data["dust"] = total
		raw, err := json.Marshal(data)
		if err != nil {
			return nil, err
		}
		row.JSON = raw
	}
	return row, nil
}

// CZSavePutMerged stores the save and applies the client's dust delta to the
// shared wallet in one transaction. The stored save's dust is the delta
// baseline; the returned balance is authoritative.
func (s *Store) CZSavePutMerged(ctx context.Context, playerID string, raw []byte) (int, int, error) {
	data, err := czParse(raw)
	if err != nil {
		return 0, 0, err
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return 0, 0, err
	}
	defer tx.Rollback()

	storedVersion := 0
	hasStored := false
	var storedRaw string
	err = tx.QueryRowContext(ctx,
		`SELECT version, json FROM cz_saves WHERE player_id = ?`, playerID).
		Scan(&storedVersion, &storedRaw)
	switch {
	case err == nil:
		hasStored = true
	case errors.Is(err, sql.ErrNoRows):
	default:
		return 0, 0, err
	}

	var delta int
	if hasStored {
		stored, err := czParse([]byte(storedRaw))
		if err != nil {
			return 0, 0, err
		}
		if err := s.mergeStoredDustTx(ctx, tx, playerID, stored); err != nil {
			return 0, 0, err
		}
		delta = czInt(data["dust"]) - czInt(stored["dust"])
	} else {
		// 首次上传：新档初始尘直接进入共享钱包。
		delta = czInt(data["dust"])
	}

	total, err := totalDustTx(ctx, tx, playerID)
	if err != nil {
		return 0, 0, err
	}
	switch {
	case delta > 0:
		if err := s.AddDust(ctx, tx, playerID, CZDustPOI, delta); err != nil {
			return 0, 0, err
		}
	case delta < 0:
		// 客户端余额不应为负；并发消费导致不足时按可用余额结算。
		spend := -delta
		if spend > total {
			spend = total
		}
		if spend > 0 {
			if err := s.SpendDustTx(ctx, tx, playerID, spend); err != nil {
				return 0, 0, err
			}
		}
	}
	total, err = totalDustTx(ctx, tx, playerID)
	if err != nil {
		return 0, 0, err
	}

	data["dust"] = total
	data["dustMerged"] = true
	next, err := json.Marshal(data)
	if err != nil {
		return 0, 0, err
	}
	version := storedVersion + 1
	if !hasStored {
		version = 1
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO cz_saves (player_id, version, json, postcards, achievements, trips, shop_level, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(player_id) DO UPDATE SET
			version = excluded.version, json = excluded.json, postcards = excluded.postcards,
			achievements = excluded.achievements, trips = excluded.trips,
			shop_level = excluded.shop_level, updated_at = excluded.updated_at
	`, playerID, version, string(next),
		len(czSlice(data["postcards"])), len(czSlice(data["achievements"])),
		czInt(czMap(data["stats"])["trips"]), max(1, czInt(data["shopLevel"])),
		time.Now().UnixMilli()); err != nil {
		return 0, 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, 0, err
	}
	return version, total, nil
}
