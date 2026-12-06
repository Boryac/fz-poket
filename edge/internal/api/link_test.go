package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func seedDust(t *testing.T, h *Handler, playerID string, amount int) {
	t.Helper()
	tx, err := h.store.DB.BeginTx(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := h.store.AddDust(context.Background(), tx, playerID, linkDustPoi, amount); err != nil {
		_ = tx.Rollback()
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
}

func totalDust(t *testing.T, h *Handler, playerID string) int {
	t.Helper()
	n, err := h.store.TotalDust(context.Background(), playerID)
	if err != nil {
		t.Fatal(err)
	}
	return n
}

// registerAccount 创建一名已注册主程序玩家并返回可用的 fz_session。
func registerAccount(t *testing.T, h *Handler, username string) (string, string) {
	t.Helper()
	p, err := h.store.CreatePlayer(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := h.store.CreateAccount(context.Background(), p.ID, username, "test-hash"); err != nil {
		t.Fatal(err)
	}
	tok, err := h.store.CreateSession(context.Background(), p.ID)
	if err != nil {
		t.Fatal(err)
	}
	return p.ID, tok
}

func seedCZSave(t *testing.T, h *Handler, playerID string, save map[string]any) {
	t.Helper()
	if _, ok := save["version"]; !ok {
		save["version"] = 1
	}
	if _, ok := save["lastSeenAt"]; !ok {
		save["lastSeenAt"] = 1
	}
	if _, ok := save["postcards"]; !ok {
		save["postcards"] = []string{}
	}
	if _, ok := save["shopLevel"]; !ok {
		save["shopLevel"] = 1
	}
	raw, err := json.Marshal(save)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := h.store.CZSavePutMerged(context.Background(), playerID, raw, nil, nil); err != nil {
		t.Fatal(err)
	}
}

func saveDust(t *testing.T, h *Handler, playerID string) int {
	t.Helper()
	data, _, err := h.store.CZSaveMap(context.Background(), playerID)
	if err != nil {
		t.Fatalf("read cz save: %v", err)
	}
	n, _ := data["dust"].(float64)
	return int(n)
}

func TestGrowthConfigDefaultsToCaizongPath(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	rr := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodGet, "/api/v1/growth/config", nil)
	h.Routes().ServeHTTP(rr, r)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d", rr.Code)
	}
	var body map[string]any
	if err := json.Unmarshal(rr.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body["url"] != "/caizong/" {
		t.Fatalf("url = %v", body["url"])
	}
}

func TestCaizongPathCanBeFramed(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	rr := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodGet, "/caizong/", nil)
	h.Routes().ServeHTTP(rr, r)
	if got := rr.Header().Get("X-Frame-Options"); got != "SAMEORIGIN" {
		t.Fatalf("X-Frame-Options = %q", got)
	}
	if csp := rr.Header().Get("Content-Security-Policy"); !strings.Contains(csp, "frame-ancestors 'self'") {
		t.Fatalf("csp = %q", csp)
	}
}

func TestLinkSnapshotRequiresRegisteredAccount(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})

	// 没有主程序会话：401。
	rr := do(t, h, "GET", "/caizong/api/link/snapshot", nil, "", "")
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("no cookie status = %d body=%s", rr.Code, rr.Body.String())
	}
	var errBody struct {
		Code string `json:"code"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &errBody)
	if errBody.Code != "login_required" {
		t.Fatalf("no cookie code = %q", errBody.Code)
	}

	// 匿名玩家（有会话、无账号）：403。
	anon, err := h.store.CreatePlayer(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	anonCookie := cookieOf(t, h, anon.ID)
	rr = do(t, h, "GET", "/caizong/api/link/snapshot", nil, anonCookie, "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("anonymous status = %d body=%s", rr.Code, rr.Body.String())
	}

	// 注册账号：同进程快照，不依赖任何内部服务。
	playerID, cookie := registerAccount(t, h, "snap-user")
	rr = do(t, h, "GET", "/caizong/api/link/snapshot", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("registered status = %d body=%s", rr.Code, rr.Body.String())
	}
	var body struct {
		Main struct {
			PlayerID      string `json:"playerId"`
			UniqueCards   int    `json:"uniqueCards"`
			Authenticated bool   `json:"authenticated"`
		} `json:"main"`
		Link struct {
			MainPlayerID string `json:"mainPlayerId"`
		} `json:"link"`
		CurrentMain struct {
			PlayerID      string `json:"playerId"`
			Authenticated bool   `json:"authenticated"`
		} `json:"currentMain"`
		Catalog struct {
			MainToCz struct {
				Milestones []map[string]any `json:"milestones"`
			} `json:"mainToCz"`
			CzToMain struct {
				Milestones []map[string]any `json:"milestones"`
			} `json:"czToMain"`
		} `json:"catalog"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Main.PlayerID != playerID || body.Link.MainPlayerID != playerID || body.CurrentMain.PlayerID != playerID {
		t.Fatalf("identity mismatch: main=%q link=%q current=%q want=%q", body.Main.PlayerID, body.Link.MainPlayerID, body.CurrentMain.PlayerID, playerID)
	}
	if !body.Main.Authenticated || !body.CurrentMain.Authenticated {
		t.Fatalf("authenticated flags = %v/%v", body.Main.Authenticated, body.CurrentMain.Authenticated)
	}
	if body.Main.UniqueCards != 0 {
		t.Fatalf("uniqueCards = %d", body.Main.UniqueCards)
	}
	if len(body.Catalog.MainToCz.Milestones) == 0 || len(body.Catalog.CzToMain.Milestones) == 0 {
		t.Fatalf("catalog missing: %+v", body.Catalog)
	}
}

type exchangeResp struct {
	OK        bool `json:"ok"`
	Already   bool `json:"already"`
	Cost      int  `json:"cost"`
	Remaining int  `json:"remaining"`
	Reward    struct {
		Kind string `json:"kind"`
		Qty  int    `json:"qty"`
	} `json:"reward"`
	Save json.RawMessage `json:"save"`
}

func TestLinkExchangeMainToCzAtomicAndIdempotent(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "exchange-user")
	seedDust(t, h, playerID, 100)
	seedCZSave(t, h, playerID, map[string]any{"dust": 0})

	call := func(requestID string) *httptest.ResponseRecorder {
		return do(t, h, "POST", "/caizong/api/link/main-to-cz", map[string]any{
			"packageId": "main-to-cz-meal", "requestId": requestID,
		}, cookie, "")
	}

	rr := call("req-link-atomic-1")
	if rr.Code != http.StatusOK {
		t.Fatalf("first status = %d body=%s", rr.Code, rr.Body.String())
	}
	var first exchangeResp
	if err := json.Unmarshal(rr.Body.Bytes(), &first); err != nil {
		t.Fatal(err)
	}
	if first.Already {
		t.Fatal("first exchange reported already")
	}
	if got := totalDust(t, h, playerID); got != 80 {
		t.Fatalf("main dust after first = %d, want 80", got)
	}
	if got := saveDust(t, h, playerID); got != 80 {
		t.Fatalf("cz save dust after meal = %d, want 80 (wallet mirror)", got)
	}
	var returned map[string]any
	if err := json.Unmarshal(first.Save, &returned); err != nil {
		t.Fatalf("returned save: %v", err)
	}
	if n, _ := returned["dust"].(float64); int(n) != 80 {
		t.Fatalf("returned save dust = %v", returned["dust"])
	}

	// 同一个 requestId 重放：不重复扣费/发奖。
	rr = call("req-link-atomic-1")
	if rr.Code != http.StatusOK {
		t.Fatalf("retry status = %d body=%s", rr.Code, rr.Body.String())
	}
	var again exchangeResp
	if err := json.Unmarshal(rr.Body.Bytes(), &again); err != nil {
		t.Fatal(err)
	}
	if !again.Already {
		t.Fatal("retry did not report already")
	}
	if got := totalDust(t, h, playerID); got != 80 {
		t.Fatalf("main dust after retry = %d", got)
	}
	if got := saveDust(t, h, playerID); got != 80 {
		t.Fatalf("cz save dust after retry = %d", got)
	}
}

func TestLinkExchangeMainToCzDailyLimit(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "limit-user")
	seedDust(t, h, playerID, 500)
	seedCZSave(t, h, playerID, map[string]any{"dust": 0})

	for i, reqID := range []string{"req-limit-1", "req-limit-2", "req-limit-3", "req-limit-4"} {
		rr := do(t, h, "POST", "/caizong/api/link/main-to-cz", map[string]any{
			"packageId": "main-to-cz-meal", "requestId": reqID,
		}, cookie, "")
		if rr.Code != http.StatusOK {
			t.Fatalf("call %d status = %d body=%s", i, rr.Code, rr.Body.String())
		}
	}
	rr := do(t, h, "POST", "/caizong/api/link/main-to-cz", map[string]any{
		"packageId": "main-to-cz-meal", "requestId": "req-limit-5",
	}, cookie, "")
	if rr.Code != http.StatusConflict {
		t.Fatalf("over-limit status = %d body=%s", rr.Code, rr.Body.String())
	}
	if got := totalDust(t, h, playerID); got != 420 {
		t.Fatalf("main dust = %d, want 420", got)
	}
}

func TestLinkExchangeCzToMainSpendsSave(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "cz-spend-user")
	seedCZSave(t, h, playerID, map[string]any{"dust": 100})

	rr := do(t, h, "POST", "/caizong/api/link/cz-to-main", map[string]any{
		"packageId": "cz-to-main-charm", "requestId": "req-cz-main-1",
	}, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("first status = %d body=%s", rr.Code, rr.Body.String())
	}
	if got := totalDust(t, h, playerID); got != 40 {
		t.Fatalf("wallet dust after charm = %d, want 40", got)
	}
	if got := saveDust(t, h, playerID); got != 40 {
		t.Fatalf("cz save dust after charm = %d, want 40", got)
	}
	inv, err := h.store.GetInventory(context.Background(), playerID)
	if err != nil {
		t.Fatal(err)
	}
	if inv["lucky-charm"] != 1 {
		t.Fatalf("lucky charms = %d, want 1", inv["lucky-charm"])
	}

	// 每日上限 1：第二次即使换 requestId 也必须拒绝，且不再扣菜总尘。
	rr = do(t, h, "POST", "/caizong/api/link/cz-to-main", map[string]any{
		"packageId": "cz-to-main-charm", "requestId": "req-cz-main-2",
	}, cookie, "")
	if rr.Code != http.StatusConflict {
		t.Fatalf("second status = %d body=%s", rr.Code, rr.Body.String())
	}
	if got := saveDust(t, h, playerID); got != 40 {
		t.Fatalf("cz save dust after rejected = %d", got)
	}

	// 余额不足时拒绝，并保持存档不变。
	player2, cookie2 := registerAccount(t, h, "cz-poor-user")
	seedCZSave(t, h, player2, map[string]any{"dust": 10})
	rr = do(t, h, "POST", "/caizong/api/link/cz-to-main", map[string]any{
		"packageId": "cz-to-main-charm", "requestId": "req-cz-main-3",
	}, cookie2, "")
	if rr.Code != http.StatusConflict {
		t.Fatalf("poor status = %d body=%s", rr.Code, rr.Body.String())
	}
	if got := saveDust(t, h, player2); got != 10 {
		t.Fatalf("cz save dust after rejected poor = %d", got)
	}
}

// 菜总尘与坊巷尘合并：旧档首次读取并入主钱包；PUT 存档按差分更新钱包并回传权威余额。
func TestCZDustWalletMergeAndDelta(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "dust-merge")
	seedDust(t, h, playerID, 25)
	seedCZSave(t, h, playerID, map[string]any{"dust": 100})

	// 首次进入：旧档菜总尘 100 并入主钱包，存档镜像同步为 125。
	rr := do(t, h, "POST", "/caizong/api/session", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("session = %d body=%s", rr.Code, rr.Body.String())
	}
	if got := totalDust(t, h, playerID); got != 125 {
		t.Fatalf("wallet after merge = %d, want 125", got)
	}
	if got := saveDust(t, h, playerID); got != 125 {
		t.Fatalf("save dust after merge = %d, want 125", got)
	}

	// PUT 存档：+30 差分 → 钱包 155；-40 差分 → 钱包 115。
	putSave := func(dust int) {
		rr = do(t, h, "PUT", "/caizong/api/save", map[string]any{
			"save": map[string]any{
				"version": 1, "lastSeenAt": 1, "postcards": []string{}, "shopLevel": 1,
				"dust": dust, "dustMerged": true, "stats": map[string]any{"trips": 0},
			},
		}, cookie, "")
		if rr.Code != http.StatusOK {
			t.Fatalf("put %d = %d body=%s", dust, rr.Code, rr.Body.String())
		}
	}

	putSave(155)
	if got := totalDust(t, h, playerID); got != 155 {
		t.Fatalf("wallet after +30 delta = %d, want 155", got)
	}

	putSave(115)
	var body struct {
		Dust int `json:"dust"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &body)
	if body.Dust != 115 {
		t.Fatalf("put down returned dust = %d, want 115", body.Dust)
	}
	if got := totalDust(t, h, playerID); got != 115 {
		t.Fatalf("wallet after -40 delta = %d, want 115", got)
	}
}

func TestLinkGrantCaizongMilestonesIdempotent(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, _ := registerAccount(t, h, "milestone-user")

	stamps := map[string]any{}
	for i := 0; i < 13; i++ {
		stamps["s"+string(rune('a'+i))] = 1
	}
	seedCZSave(t, h, playerID, map[string]any{
		"postcards": []string{"pc-1", "pc-2", "pc-3", "pc-4", "pc-5"},
		"stamps":    stamps,
		"stats":     map[string]any{"trips": 5},
		"daily":     map[string]any{"date": time.Now().Format("2006-01-02"), "trips": 1},
	})

	snap, err := h.store.CZSnapshot(context.Background(), playerID)
	if err != nil {
		t.Fatal(err)
	}
	first, err := h.grantCaizongMilestones(context.Background(), playerID, snap)
	if err != nil {
		t.Fatal(err)
	}
	if len(first) != 4 { // trips-5, postcards-5, stamps-13, daily
		t.Fatalf("first grants = %+v", first)
	}
	second, err := h.grantCaizongMilestones(context.Background(), playerID, snap)
	if err != nil {
		t.Fatal(err)
	}
	if len(second) != 0 {
		t.Fatalf("second grants = %+v", second)
	}
	if got := totalDust(t, h, playerID); got != 200 {
		t.Fatalf("dust = %d, want 200", got)
	}
}
