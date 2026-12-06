package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strings"
	"time"

	"fzd/internal/store"
)

// 菜总出门联动：主程序是经济与账号的权威方。菜总已是 edge 内的附属模块，
// 因此这里直接读写同一份 fz.db，不再有服务间 HTTP 调用。
const (
	linkDustPoi    = "poi-sanfang"
	linkDailyLimit = 80 // 主程序 → 菜总每日最多花掉的坊巷尘
	linkDailyDust  = 10 // 菜总今日有出行 → 主程序每日坊巷尘
)

type linkReward struct {
	Kind string `json:"kind"` // dust | clover | meal | item
	ID   string `json:"id,omitempty"`
	Qty  int    `json:"qty"`
}

type linkMainMilestone struct {
	ID     string     `json:"id"`
	Need   int        `json:"need"`
	Reward linkReward `json:"reward"`
}

type linkCzMilestone struct {
	ID     string `json:"id"`
	Metric string `json:"metric"` // trips | postcards | stamps | special
	Need   int    `json:"need"`
	Dust   int    `json:"dust"`
}

type linkPackage struct {
	ID           string     `json:"id"`
	Direction    string     `json:"direction"` // main-to-cz | cz-to-main
	Name         string     `json:"name"`
	Desc         string     `json:"desc"`
	CostMainDust int        `json:"costMainDust,omitempty"`
	CostCzDust   int        `json:"costCzDust,omitempty"`
	CostClover   int        `json:"costClover,omitempty"`
	Reward       linkReward `json:"reward"`
	DailyMetric  string     `json:"dailyMetric"`
	DailyLimit   int        `json:"dailyLimit"`
}

type linkCatalog struct {
	MainToCz struct {
		Milestones  []linkMainMilestone `json:"milestones"`
		DailyReward linkReward          `json:"dailyReward"`
		Packages    []linkPackage       `json:"packages"`
	} `json:"mainToCz"`
	CzToMain struct {
		Milestones []linkCzMilestone `json:"milestones"`
		DailyDust  int               `json:"dailyDust"`
		Packages   []linkPackage     `json:"packages"`
	} `json:"czToMain"`
	Daily linkDaily `json:"daily"`
}

type linkDaily struct {
	MainDustUsed  int `json:"mainDustUsed"`
	MainDustLimit int `json:"mainDustLimit"`
	CzCharmUsed   int `json:"czCharmUsed"`
	CzCharmLimit  int `json:"czCharmLimit"`
	CzCloverUsed  int `json:"czCloverUsed"`
	CzCloverLimit int `json:"czCloverLimit"`
}

var linkMainMilestones = []linkMainMilestone{
	{ID: "main-cards-1", Need: 1, Reward: linkReward{Kind: "dust", Qty: 10}},
	{ID: "main-cards-3", Need: 3, Reward: linkReward{Kind: "dust", Qty: 30}},
	{ID: "main-cards-6", Need: 6, Reward: linkReward{Kind: "dust", Qty: 60}},
}

var linkCzMilestones = []linkCzMilestone{
	{ID: "cz-trips-5", Metric: "trips", Need: 5, Dust: 20},
	{ID: "cz-trips-15", Metric: "trips", Need: 15, Dust: 60},
	{ID: "cz-trips-30", Metric: "trips", Need: 30, Dust: 120},
	{ID: "cz-postcards-5", Metric: "postcards", Need: 5, Dust: 20},
	{ID: "cz-postcards-10", Metric: "postcards", Need: 10, Dust: 40},
	{ID: "cz-postcards-20", Metric: "postcards", Need: 20, Dust: 100},
	{ID: "cz-postcards-36", Metric: "postcards", Need: 36, Dust: 240},
	{ID: "cz-stamps-13", Metric: "stamps", Need: 13, Dust: 150},
	{ID: "cz-special-1", Metric: "special", Need: 1, Dust: 50},
}

var linkPackages = []linkPackage{
	{
		ID: "main-to-cz-meal", Direction: "main-to-cz", Name: "锅边糊便当",
		Desc: "用 20 坊巷尘，给菜总路上带一份热乎的锅边糊。", CostMainDust: 20,
		Reward: linkReward{Kind: "meal", ID: "guobianhu", Qty: 1}, DailyMetric: "main_dust", DailyLimit: linkDailyLimit,
	},
	{
		ID: "main-to-cz-clover", Direction: "main-to-cz", Name: "四叶草 ×2",
		Desc: "用 50 坊巷尘，换 2 株护身四叶草。", CostMainDust: 50,
		Reward: linkReward{Kind: "clover", Qty: 2}, DailyMetric: "main_dust", DailyLimit: linkDailyLimit,
	},
	{
		ID: "cz-to-main-charm", Direction: "cz-to-main", Name: "幸运符 ×1",
		Desc: "用 60 坊巷尘，给下一包换一张幸运符。", CostCzDust: 60,
		Reward: linkReward{Kind: "item", ID: "lucky-charm", Qty: 1}, DailyMetric: "cz_charm", DailyLimit: 1,
	},
	{
		ID: "cz-to-main-dust", Direction: "cz-to-main", Name: "坊巷尘 ×30",
		Desc: "用 3 株四叶草，换 30 坊巷尘。", CostClover: 3,
		Reward: linkReward{Kind: "dust", Qty: 30}, DailyMetric: "cz_clover", DailyLimit: 1,
	},
}

var errLinkDaily = errors.New("link daily limit")

func isCaizongPath(path string) bool {
	return path == "/caizong" || strings.HasPrefix(path, "/caizong/")
}

func today() string { return time.Now().Format("2006-01-02") }

func (h *Handler) growthConfig(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"url":       "/caizong/",
		"available": h.czWeb != "",
	})
}

type linkGrantView struct {
	ID     string `json:"id"`
	Amount int    `json:"amount"`
}

type czSnapshotView struct {
	PlayerID         string `json:"id"`
	Name             string `json:"name"`
	Postcards        int    `json:"postcards"`
	SpecialPostcards int    `json:"specialPostcards"`
	Trips            int    `json:"trips"`
	TripsToday       int    `json:"tripsToday"`
	Stamps           int    `json:"stamps"`
	ShopLevel        int    `json:"shopLevel"`
	Achievements     int    `json:"achievements"`
	LastSeenAt       int64  `json:"lastSeenAt"`
	UpdatedAt        int64  `json:"updatedAt"`
}

func snapView(s *store.CZSnapshot) czSnapshotView {
	return czSnapshotView{
		PlayerID: s.PlayerID, Name: s.Name, Postcards: s.Postcards, SpecialPostcards: s.SpecialPostcards,
		Trips: s.Trips, TripsToday: s.TripsToday, Stamps: s.Stamps, ShopLevel: s.ShopLevel,
		Achievements: s.Achievements, LastSeenAt: s.LastSeenAt, UpdatedAt: s.UpdatedAt,
	}
}

func (h *Handler) growthStatus(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "会话已过期")
		return
	}
	snap, err := h.store.CZSnapshot(r.Context(), p.ID)
	linked := err == nil
	available := true
	resp := map[string]any{
		"linked":    linked,
		"available": available,
		"url":       "/caizong/",
	}
	if err != nil && !errors.Is(err, store.ErrNoCZSave) {
		resp["available"] = false
	}
	if linked {
		resp["caizong"] = snapView(snap)
	}
	dust, _ := h.store.ListDust(r.Context(), p.ID)
	if dust == nil {
		dust = []store.DustBalance{}
	}
	resp["dust"] = dust
	writeJSON(w, http.StatusOK, resp)
}

func (h *Handler) growthSync(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "会话已过期")
		return
	}
	snap, err := h.store.CZSnapshot(r.Context(), p.ID)
	dust, _ := h.store.ListDust(r.Context(), p.ID)
	if dust == nil {
		dust = []store.DustBalance{}
	}
	resp := map[string]any{
		"linked":    false,
		"available": true,
		"granted":   []linkGrantView{},
		"dust":      dust,
	}
	if err != nil {
		if !errors.Is(err, store.ErrNoCZSave) {
			resp["available"] = false
		}
		writeJSON(w, http.StatusOK, resp)
		return
	}
	granted, err := h.grantCaizongMilestones(r.Context(), p.ID, snap)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "sync_failed", "联动奖励结算失败")
		return
	}
	resp["linked"] = true
	resp["caizong"] = snapView(snap)
	resp["granted"] = granted
	if dust, err = h.store.ListDust(r.Context(), p.ID); err != nil || dust == nil {
		dust = []store.DustBalance{}
	}
	resp["dust"] = dust
	writeJSON(w, http.StatusOK, resp)
}

func (h *Handler) grantCaizongMilestones(ctx context.Context, mainPlayerID string, snap *store.CZSnapshot) ([]linkGrantView, error) {
	regular := snap.Postcards - snap.SpecialPostcards
	if regular < 0 {
		regular = 0
	}
	values := map[string]int{
		"trips":     snap.Trips,
		"postcards": regular,
		"stamps":    snap.Stamps,
		"special":   snap.SpecialPostcards,
	}
	tx, err := h.store.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	granted := []linkGrantView{}
	for _, ms := range linkCzMilestones {
		if values[ms.Metric] < ms.Need {
			continue
		}
		inserted, err := h.store.LinkGrantTx(ctx, tx, snap.PlayerID, ms.ID, mainPlayerID, ms.Dust)
		if err != nil {
			return nil, err
		}
		if !inserted {
			continue
		}
		if err := h.store.AddDust(ctx, tx, mainPlayerID, linkDustPoi, ms.Dust); err != nil {
			return nil, err
		}
		if _, err := h.store.AppendLedgerTx(ctx, tx, mainPlayerID, store.CurrencyDust, ms.Dust,
			"cz_milestone", "milestone", ms.ID, "cz-milestone:"+mainPlayerID+":"+ms.ID); err != nil {
			return nil, err
		}
		granted = append(granted, linkGrantView{ID: ms.ID, Amount: ms.Dust})
	}
	if snap.TripsToday > 0 {
		rewardID := "cz-daily-" + today()
		inserted, err := h.store.LinkGrantTx(ctx, tx, snap.PlayerID, rewardID, mainPlayerID, linkDailyDust)
		if err != nil {
			return nil, err
		}
		if inserted {
			if err := h.store.AddDust(ctx, tx, mainPlayerID, linkDustPoi, linkDailyDust); err != nil {
				return nil, err
			}
			if _, err := h.store.AppendLedgerTx(ctx, tx, mainPlayerID, store.CurrencyDust, linkDailyDust,
				"cz_daily", "milestone", rewardID, "cz-daily:"+mainPlayerID+":"+rewardID); err != nil {
				return nil, err
			}
			granted = append(granted, linkGrantView{ID: "cz-daily", Amount: linkDailyDust})
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return granted, nil
}

// linkSnapshotFor 提供菜总面板需要的“主程序进度 + 兑换目录”，全部为同进程实时数据。
func (h *Handler) linkSnapshotFor(ctx context.Context, playerID string) (map[string]any, error) {
	name := h.store.CZName(ctx, playerID)
	cards, err := h.store.OwnedCardDefs(ctx, playerID)
	if err != nil {
		return nil, err
	}
	cardIDs := make([]string, 0, len(cards))
	for id := range cards {
		cardIDs = append(cardIDs, id)
	}
	sort.Strings(cardIDs)
	dust, err := h.store.TotalDust(ctx, playerID)
	if err != nil {
		return nil, err
	}
	checkins, _ := h.store.CountSuccessfulCheckins(ctx, playerID)
	checkinsToday, _ := h.store.CountSuccessfulCheckinsToday(ctx, playerID)
	packsOpened, _ := h.store.CountOpenedPacks(ctx, playerID)
	inventory, _ := h.store.GetInventory(ctx, playerID)
	mainUsed, _ := h.store.LinkDailyValue(ctx, playerID, today(), "main_dust")
	charmUsed, _ := h.store.LinkDailyValue(ctx, playerID, today(), "cz_charm")
	cloverUsed, _ := h.store.LinkDailyValue(ctx, playerID, today(), "cz_clover")

	cat := linkCatalog{Daily: linkDaily{
		MainDustUsed: mainUsed, MainDustLimit: linkDailyLimit,
		CzCharmUsed: charmUsed, CzCharmLimit: 1,
		CzCloverUsed: cloverUsed, CzCloverLimit: 1,
	}}
	cat.MainToCz.Milestones = linkMainMilestones
	cat.MainToCz.DailyReward = linkReward{Kind: "clover", Qty: 2}
	cat.MainToCz.Packages = filterPackages("main-to-cz")
	cat.CzToMain.Milestones = linkCzMilestones
	cat.CzToMain.DailyDust = linkDailyDust
	cat.CzToMain.Packages = filterPackages("cz-to-main")

	return map[string]any{
		"main": map[string]any{
			"playerId":      playerID,
			"displayName":   name,
			"authenticated": true,
			"uniqueCards":   len(cardIDs),
			"cardIds":       cardIDs,
			"dustTotal":     dust,
			"checkins":      checkins,
			"checkinsToday": checkinsToday > 0,
			"packsOpened":   packsOpened,
			"luckyCharms":   inventory["lucky-charm"],
			"updatedAt":     time.Now().Unix(),
		},
		"catalog": cat,
	}, nil
}

func filterPackages(direction string) []linkPackage {
	out := make([]linkPackage, 0, len(linkPackages))
	for _, pkg := range linkPackages {
		if pkg.Direction == direction {
			out = append(out, pkg)
		}
	}
	return out
}

func findPackage(id, direction string) *linkPackage {
	for i := range linkPackages {
		if linkPackages[i].ID == id && linkPackages[i].Direction == direction {
			return &linkPackages[i]
		}
	}
	return nil
}

// linkExchange 在同一个 SQLite 事务里完成扣费、发奖与台账，客户端只负责 hydrate 返回的存档。
func (h *Handler) linkExchange(ctx context.Context, playerID, direction, packageID, requestID string) (map[string]any, int, error) {
	pkg := findPackage(packageID, direction)
	if pkg == nil {
		return nil, http.StatusBadRequest, errors.New("没有这个联动兑换")
	}
	subject := playerID
	limit := pkg.DailyLimit
	if pkg.Direction == "main-to-cz" {
		limit = linkDailyLimit
	}
	if existing, err := h.store.LinkExchangeByRequest(ctx, subject, requestID); err == nil {
		if existing.MainPlayerID != playerID || existing.CZPlayerID != playerID {
			return nil, http.StatusConflict, errors.New("兑换请求已被其他账号使用")
		}
		used, _ := h.store.LinkDailyValue(ctx, subject, today(), pkg.DailyMetric)
		remaining := limit - used
		if remaining < 0 {
			remaining = 0
		}
		var reward linkReward
		_ = json.Unmarshal([]byte(existing.Reward), &reward)
		return map[string]any{
			"ok": true, "already": true, "reward": reward, "cost": existing.Cost,
			"remaining": remaining, "save": h.czSaveRaw(ctx, playerID),
		}, http.StatusOK, nil
	} else if !errors.Is(err, store.ErrNotFound) {
		return nil, http.StatusInternalServerError, err
	}

	used, err := h.store.LinkDailyValue(ctx, subject, today(), pkg.DailyMetric)
	if err != nil {
		return nil, http.StatusInternalServerError, errors.New("读取每日额度失败")
	}
	if pkg.Direction == "main-to-cz" {
		if used+pkg.CostMainDust > linkDailyLimit {
			return nil, http.StatusConflict, errors.New("今日联动额度已用完")
		}
		if err := h.exchangeMainToCz(ctx, playerID, pkg, requestID, used); err != nil {
			switch {
			case errors.Is(err, store.ErrNotEnoughDust):
				return nil, http.StatusConflict, errors.New("坊巷尘不足")
			case errors.Is(err, store.ErrNoCZSave):
				return nil, http.StatusConflict, errors.New("请先进入一次菜总再兑换")
			default:
				return nil, http.StatusInternalServerError, errors.New("兑换失败")
			}
		}
		return map[string]any{
			"ok": true, "already": false, "reward": pkg.Reward, "cost": pkg.CostMainDust,
			"remaining": linkDailyLimit - used - pkg.CostMainDust, "save": h.czSaveRaw(ctx, playerID),
		}, http.StatusOK, nil
	}

	if used+1 > pkg.DailyLimit {
		return nil, http.StatusConflict, errors.New("今日该兑换已达上限")
	}
	if err := h.exchangeCzToMain(ctx, playerID, pkg, requestID); err != nil {
		switch {
		case errors.Is(err, store.ErrCZCurrency):
			return nil, http.StatusConflict, errors.New("菜总物资不足")
		case errors.Is(err, store.ErrNoCZSave):
			return nil, http.StatusConflict, errors.New("请先进入一次菜总再兑换")
		default:
			return nil, http.StatusInternalServerError, errors.New("兑换失败")
		}
	}
	return map[string]any{
		"ok": true, "already": false, "reward": pkg.Reward, "cost": 0,
		"remaining": pkg.DailyLimit - used - 1, "save": h.czSaveRaw(ctx, playerID),
	}, http.StatusOK, nil
}

func (h *Handler) czSaveRaw(ctx context.Context, playerID string) json.RawMessage {
	save, err := h.store.CZSaveView(ctx, playerID)
	if err != nil || save == nil {
		return json.RawMessage("null")
	}
	return json.RawMessage(h.normalizeCZUR(ctx, playerID, []byte(save.JSON)))
}

func (h *Handler) exchangeMainToCz(ctx context.Context, playerID string, pkg *linkPackage, requestID string, used int) error {
	tx, err := h.store.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := h.store.SpendDustTx(ctx, tx, playerID, pkg.CostMainDust); err != nil {
		return err
	}
	if _, err := h.store.AppendLedgerTx(ctx, tx, playerID, store.CurrencyDust, -pkg.CostMainDust,
		"link_exchange", "package", requestID, "link-exchange:"+playerID+":"+requestID+":dust"); err != nil {
		return err
	}
	if err := h.store.LinkDailyAddTx(ctx, tx, playerID, today(), pkg.DailyMetric, pkg.CostMainDust); err != nil {
		return err
	}
	reward, _ := json.Marshal(pkg.Reward)
	if err := h.store.LinkExchangeInsertTx(ctx, tx, &store.LinkExchange{
		SubjectID: playerID, RequestID: requestID, Direction: pkg.Direction,
		PackageID: pkg.ID, CZPlayerID: playerID, MainPlayerID: playerID,
		Reward: string(reward), Cost: pkg.CostMainDust,
	}); err != nil {
		return err
	}
	if err := h.store.CZCreditRewardTx(ctx, tx, playerID, pkg.Reward.Kind, pkg.Reward.ID, pkg.Reward.Qty); err != nil {
		return err
	}
	return tx.Commit()
}

func (h *Handler) exchangeCzToMain(ctx context.Context, playerID string, pkg *linkPackage, requestID string) error {
	tx, err := h.store.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := h.store.CZSpendTx(ctx, tx, playerID, pkg.CostCzDust, pkg.CostClover); err != nil {
		return err
	}
	if err := h.applyLinkRewardTx(ctx, tx, playerID, pkg.Reward); err != nil {
		return err
	}
	if err := h.store.LinkDailyAddTx(ctx, tx, playerID, today(), pkg.DailyMetric, 1); err != nil {
		return err
	}
	reward, _ := json.Marshal(pkg.Reward)
	if err := h.store.LinkExchangeInsertTx(ctx, tx, &store.LinkExchange{
		SubjectID: playerID, RequestID: requestID, Direction: pkg.Direction,
		PackageID: pkg.ID, CZPlayerID: playerID, MainPlayerID: playerID,
		Reward: string(reward), Cost: 0,
	}); err != nil {
		return err
	}
	return tx.Commit()
}

func (h *Handler) applyLinkRewardTx(ctx context.Context, tx *sql.Tx, playerID string, reward linkReward) error {
	switch reward.Kind {
	case "item":
		return h.store.CreditItemTx(ctx, tx, playerID, reward.ID, reward.Qty)
	case "dust":
		if err := h.store.AddDust(ctx, tx, playerID, linkDustPoi, reward.Qty); err != nil {
			return err
		}
		_, err := h.store.AppendLedgerTx(ctx, tx, playerID, store.CurrencyDust, reward.Qty,
			"link_reward", "package", reward.ID, "")
		return err
	case "clover", "meal":
		return h.store.CZCreditRewardTx(ctx, tx, playerID, reward.Kind, reward.ID, reward.Qty)
	default:
		return errors.New("unsupported reward kind: " + reward.Kind)
	}
}

func validRequestID(id string) bool {
	if len(id) < 6 || len(id) > 80 {
		return false
	}
	for _, r := range id {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			continue
		}
		return false
	}
	return true
}
