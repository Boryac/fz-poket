package store

// 菜总尘与主程序坊巷尘合并为同一钱包：
//   dust 表是唯一真相，cz_saves.json 里的 dust 只是最近一次同步的镜像。
// 碎片同理：fragments 表是唯一真相，存档里的 fragments 仅为镜像。
// 客户端本地加减后，PUT 存档用 incoming - stored 的差分落库；
// 旧存档首次读取时把其中的 dust/fragments 一次性并入钱包（标记防重复）。

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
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

func czHas(data map[string]any, key string) bool {
	_, ok := data[key]
	return ok
}

// mergeStoredCurrenciesTx folds a pre-merge save's dust/fragments into the
// shared wallets once. The caller's data map is marked even at zero balance so
// the migration never runs twice.
func (s *Store) mergeStoredCurrenciesTx(ctx context.Context, tx *sql.Tx, playerID string, data map[string]any) error {
	if merged, _ := data["dustMerged"].(bool); !merged {
		if dust := czInt(data["dust"]); dust > 0 {
			if err := s.AddDust(ctx, tx, playerID, CZDustPOI, dust); err != nil {
				return err
			}
			if _, err := s.AppendLedgerTx(ctx, tx, playerID, CurrencyDust, dust,
				"legacy_merge", "cz_save", playerID, "cz-legacy:"+playerID+":dust"); err != nil {
				return err
			}
		}
		data["dustMerged"] = true
	}
	if merged, _ := data["fragmentsMerged"].(bool); !merged {
		if fragments := czInt(data["fragments"]); fragments > 0 {
			if err := s.AddFragmentsTx(ctx, tx, playerID, fragments); err != nil {
				return err
			}
			if _, err := s.AppendLedgerTx(ctx, tx, playerID, CurrencyFragment, fragments,
				"legacy_merge", "cz_save", playerID, "cz-legacy:"+playerID+":fragment"); err != nil {
				return err
			}
		}
		data["fragmentsMerged"] = true
	}
	return nil
}

// SyncCZMirror writes the current shared-wallet balances back into the cz_saves
// mirror so that a server-side wallet change (fragment exchange, pack exchange)
// is not counted again as a client-side delta on the next save PUT. It opens
// its own transaction after the wallet change has committed. No save row
// (player never opened caizong) is a no-op.
func (s *Store) SyncCZMirror(ctx context.Context, playerID string) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	dust, err := totalDustTx(ctx, tx, playerID)
	if err != nil {
		return err
	}
	fragments, err := s.fragmentBalanceTx(ctx, tx, playerID)
	if err != nil {
		return err
	}
	err = s.CZUpdateSaveTx(ctx, tx, playerID, func(data map[string]any) error {
		data["dust"] = dust
		data["fragments"] = fragments
		data["dustMerged"] = true
		data["fragmentsMerged"] = true
		return nil
	})
	if err != nil && !errors.Is(err, ErrNoCZSave) {
		return err
	}
	return tx.Commit()
}

func writeCZSaveTx(ctx context.Context, tx *sql.Tx, playerID string, version int, data map[string]any) (int, error) {
	next, err := json.Marshal(data)
	if err != nil {
		return 0, err
	}
	nextVersion := version + 1
	if version == 0 {
		nextVersion = 1
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO cz_saves (player_id, version, json, postcards, achievements, trips, shop_level, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(player_id) DO UPDATE SET
			version = excluded.version, json = excluded.json, postcards = excluded.postcards,
			achievements = excluded.achievements, trips = excluded.trips,
			shop_level = excluded.shop_level, updated_at = excluded.updated_at
	`, playerID, nextVersion, string(next),
		len(czSlice(data["postcards"])), len(czSlice(data["achievements"])),
		czInt(czMap(data["stats"])["trips"]), max(1, czInt(data["shopLevel"])),
		time.Now().UnixMilli()); err != nil {
		return 0, err
	}
	return nextVersion, nil
}

// CZSaveView returns the save with dust and fragments mirrored from the shared
// wallets. The mirrored values are persisted as the next PUT's delta baseline;
// otherwise a client that immediately re-uploads the hydrated total would
// count an external wallet change twice.
func (s *Store) CZSaveView(ctx context.Context, playerID string) (*CZSave, error) {
	row, err := s.CZSave(ctx, playerID)
	if err != nil {
		return nil, err
	}
	data, err := czParse(row.JSON)
	if err != nil {
		return nil, err
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	dustMarked, _ := data["dustMerged"].(bool)
	fragmentMarked, _ := data["fragmentsMerged"].(bool)
	if err := s.mergeStoredCurrenciesTx(ctx, tx, playerID, data); err != nil {
		return nil, err
	}
	dustTotal, err := totalDustTx(ctx, tx, playerID)
	if err != nil {
		return nil, err
	}
	fragmentTotal, err := s.fragmentBalanceTx(ctx, tx, playerID)
	if err != nil {
		return nil, err
	}
	// 旧档即使余额为 0 也必须落盘标记，否则下一次读取会再次合并。
	dirty := !dustMarked || !fragmentMarked
	if czInt(data["dust"]) != dustTotal {
		data["dust"] = dustTotal
		dirty = true
	}
	if czInt(data["fragments"]) != fragmentTotal {
		data["fragments"] = fragmentTotal
		dirty = true
	}
	if dirty {
		version, err := writeCZSaveTx(ctx, tx, playerID, row.Version, data)
		if err != nil {
			return nil, err
		}
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		raw, err := json.Marshal(data)
		if err != nil {
			return nil, err
		}
		row.Version, row.JSON = version, raw
		return row, nil
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return row, nil
}

// CZSavePutMerged stores the save and applies the client's dust/fragment
// deltas to the shared wallets in one transaction. The client's last
// confirmed server balance (base*) is the delta baseline; legacy clients
// that omit it fall back to the stored mirror. The returned balances are
// authoritative.
func (s *Store) CZSavePutMerged(ctx context.Context, playerID string, raw []byte, baseDust, baseFragments *int) (int, int, int, error) {
	data, err := czParse(raw)
	if err != nil {
		return 0, 0, 0, err
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return 0, 0, 0, err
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
		return 0, 0, 0, err
	}

	stored := map[string]any{}
	if hasStored {
		stored, err = czParse([]byte(storedRaw))
		if err != nil {
			return 0, 0, 0, err
		}
		if err := s.mergeStoredCurrenciesTx(ctx, tx, playerID, stored); err != nil {
			return 0, 0, 0, err
		}
	}

	// Old clients may omit a currency field; treat it as untouched rather than
	// as an implicit "spend everything". When the client supplies the last
	// server balance it saw, use that instead of the stored mirror so an
	// external spend cannot be re-credited by a stale iframe.
	dustDelta := 0
	if hasStored && czHas(data, "dust") {
		base := czInt(stored["dust"])
		if baseDust != nil {
			base = *baseDust
		}
		dustDelta = czInt(data["dust"]) - base
	} else if !hasStored && czHas(data, "dust") {
		base := 0
		if baseDust != nil {
			base = *baseDust
		}
		dustDelta = czInt(data["dust"]) - base
	}
	fragmentDelta := 0
	if hasStored && czHas(data, "fragments") {
		base := czInt(stored["fragments"])
		if baseFragments != nil {
			base = *baseFragments
		}
		fragmentDelta = czInt(data["fragments"]) - base
	} else if !hasStored && czHas(data, "fragments") {
		base := 0
		if baseFragments != nil {
			base = *baseFragments
		}
		fragmentDelta = czInt(data["fragments"]) - base
	}

	nextVersion := storedVersion + 1
	if !hasStored {
		nextVersion = 1
	}
	if _, err := s.applyCurrencyDeltaTx(ctx, tx, playerID, CurrencyDust, dustDelta, CZDustPOI,
		"cz_sync", fmt.Sprintf("save:%d", nextVersion), fmt.Sprintf("cz-sync:%d:dust", nextVersion)); err != nil {
		return 0, 0, 0, err
	}
	if _, err := s.applyCurrencyDeltaTx(ctx, tx, playerID, CurrencyFragment, fragmentDelta, "",
		"cz_sync", fmt.Sprintf("save:%d", nextVersion), fmt.Sprintf("cz-sync:%d:fragment", nextVersion)); err != nil {
		return 0, 0, 0, err
	}

	dustTotal, err := totalDustTx(ctx, tx, playerID)
	if err != nil {
		return 0, 0, 0, err
	}
	fragmentTotal, err := s.fragmentBalanceTx(ctx, tx, playerID)
	if err != nil {
		return 0, 0, 0, err
	}
	data["dust"] = dustTotal
	data["dustMerged"] = true
	data["fragments"] = fragmentTotal
	data["fragmentsMerged"] = true
	version, err := writeCZSaveTx(ctx, tx, playerID, storedVersion, data)
	if err != nil {
		return 0, 0, 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, 0, 0, err
	}
	return version, dustTotal, fragmentTotal, nil
}

// applyCurrencyDeltaTx applies one signed delta and writes the ledger entry.
// Negative deltas are clamped to the available balance (single writer, but a
// concurrent reader may have changed the wallet between client prediction and
// this write). The returned delta is the amount actually applied.
func (s *Store) applyCurrencyDeltaTx(ctx context.Context, tx *sql.Tx, playerID, currency string, delta int, poiID, source, refID, idemKey string) (int, error) {
	if delta == 0 {
		return 0, nil
	}
	applied := delta
	switch currency {
	case CurrencyDust:
		if delta > 0 {
			if err := s.AddDust(ctx, tx, playerID, poiID, delta); err != nil {
				return 0, err
			}
		} else {
			total, err := totalDustTx(ctx, tx, playerID)
			if err != nil {
				return 0, err
			}
			spend := -delta
			if spend > total {
				spend = total
			}
			if spend > 0 {
				if err := s.SpendDustTx(ctx, tx, playerID, spend); err != nil {
					return 0, err
				}
			}
			applied = -spend
		}
	case CurrencyFragment:
		if delta > 0 {
			if err := s.AddFragmentsTx(ctx, tx, playerID, delta); err != nil {
				return 0, err
			}
		} else {
			balance, err := s.fragmentBalanceTx(ctx, tx, playerID)
			if err != nil {
				return 0, err
			}
			spend := -delta
			if spend > balance {
				spend = balance
			}
			if spend > 0 {
				if err := s.SpendFragmentsTx(ctx, tx, playerID, spend); err != nil {
					return 0, err
				}
			}
			applied = -spend
		}
	default:
		return 0, fmt.Errorf("unknown currency %q", currency)
	}
	if applied == 0 {
		return 0, nil
	}
	if _, err := s.AppendLedgerTx(ctx, tx, playerID, currency, applied, source, "cz_save", refID, idemKey); err != nil {
		return 0, err
	}
	return applied, nil
}
