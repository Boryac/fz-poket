package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"testing"
	"time"
)

func seedFragments(t *testing.T, h *Handler, playerID string, amount int) {
	t.Helper()
	tx, err := h.store.DB.BeginTx(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := h.store.AddFragmentsTx(context.Background(), tx, playerID, amount); err != nil {
		_ = tx.Rollback()
		t.Fatal(err)
	}
	if amount > 0 {
		if _, err := h.store.AppendLedgerTx(context.Background(), tx, playerID, "fragment", amount,
			"test_seed", "test", "seed", fmt.Sprintf("test-seed:%s:%d", playerID, time.Now().UnixNano())); err != nil {
			_ = tx.Rollback()
			t.Fatal(err)
		}
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
}

func seedUserCardRows(t *testing.T, h *Handler, playerID, cardDefID string, copies int) {
	t.Helper()
	for i := 0; i < copies; i++ {
		id := fmt.Sprintf("uc-test-%s-%d-%d", cardDefID, time.Now().UnixNano(), i)
		isNew := 0
		if i == 0 {
			isNew = 1
		}
		if _, err := h.store.DB.ExecContext(context.Background(), `
			INSERT INTO user_cards
			(id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled, decomposed)
			VALUES (?, ?, NULL, ?, 'poi-sanfang', ?, 'test', ?, 1, 0)`,
			id, playerID, cardDefID, time.Now().Unix()+int64(i), isNew); err != nil {
			t.Fatalf("insert user card: %v", err)
		}
	}
}

func TestEconomySummarySharesOneBalance(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "econ-summary")
	// 先建档再入账：首次 PUT 的尘/碎片会被当作初始余额，避免重复累加。
	seedCZSave(t, h, playerID, map[string]any{
		"dust":      0,
		"fragments": 0,
		"postcards": []string{"pc-1", "pc-2"},
		"stamps":    map[string]any{"s1": 1},
		"stats":     map[string]any{"trips": 3},
	})
	seedDust(t, h, playerID, 100)
	seedFragments(t, h, playerID, 7)

	rr := do(t, h, "GET", "/api/v1/economy/summary", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("summary status = %d body=%s", rr.Code, rr.Body.String())
	}
	var body struct {
		Dust      int `json:"dust"`
		Fragments int `json:"fragments"`
		Cards     struct {
			Unique int `json:"unique"`
			Total  int `json:"total"`
		} `json:"cards"`
		Caizong struct {
			Linked     bool `json:"linked"`
			Trips      int  `json:"trips"`
			Postcards  int  `json:"postcards"`
			Stamps     int  `json:"stamps"`
			ShopLevel  int  `json:"shopLevel"`
			AchieveNum int  `json:"achievements"`
		} `json:"caizong"`
		Ledger []map[string]any `json:"ledger"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Dust != 100 || body.Fragments != 7 {
		t.Fatalf("balances = dust %d fragments %d, want 100/7", body.Dust, body.Fragments)
	}
	if !body.Caizong.Linked || body.Caizong.Trips != 3 || body.Caizong.Postcards != 2 || body.Caizong.Stamps != 1 {
		t.Fatalf("caizong block = %+v", body.Caizong)
	}
	// 菜总同步后主程序用它刷新钱包条：必须同时返回尘与碎片。
	rr = do(t, h, "GET", "/api/v1/dust", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("dust status = %d", rr.Code)
	}
	var wallet struct {
		Dust      []map[string]any `json:"dust"`
		Fragments int              `json:"fragments"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &wallet); err != nil {
		t.Fatal(err)
	}
	if wallet.Fragments != 7 || len(wallet.Dust) == 0 {
		t.Fatalf("wallet = %+v, want fragments 7 and dust rows", wallet)
	}
	if len(body.Ledger) == 0 {
		t.Fatal("summary must include recent ledger entries")
	}

	rr = do(t, h, "GET", "/api/v1/economy/ledger?currency=fragment&limit=10", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("ledger status = %d", rr.Code)
	}
	var ledger struct {
		Entries []struct {
			Currency string `json:"currency"`
			Delta    int    `json:"delta"`
			Source   string `json:"source"`
		} `json:"entries"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &ledger); err != nil {
		t.Fatal(err)
	}
	if len(ledger.Entries) == 0 {
		t.Fatal("fragment ledger is empty")
	}
	for _, e := range ledger.Entries {
		if e.Currency != "fragment" {
			t.Fatalf("ledger currency = %q", e.Currency)
		}
	}
}

func TestDecomposeToFragmentsEndpointIdempotent(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "econ-decomp")
	csrf := h.csrfFor(playerID)
	seedUserCardRows(t, h, playerID, "card-sr-01", 3)

	rr := do(t, h, "POST", "/api/v1/collection/card-sr-01/decompose",
		map[string]any{"count": 99, "currency": "fragment"}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("decompose status = %d body=%s", rr.Code, rr.Body.String())
	}
	var first struct {
		Currency        string `json:"currency"`
		Decomposed      int    `json:"decomposed"`
		FragmentsEarned int    `json:"fragments_earned"`
		FragmentsBal    int    `json:"fragments_balance"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &first); err != nil {
		t.Fatal(err)
	}
	if first.Currency != "fragment" || first.Decomposed != 2 || first.FragmentsEarned != 4 || first.FragmentsBal != 4 {
		t.Fatalf("first decompose = %+v", first)
	}
	// 同一批重复卡再次提交：已经没有可分解副本，余额不变。
	rr = do(t, h, "POST", "/api/v1/collection/card-sr-01/decompose",
		map[string]any{"count": 99, "currency": "fragment"}, cookie, csrf)
	if rr.Code != http.StatusConflict {
		t.Fatalf("second decompose status = %d body=%s", rr.Code, rr.Body.String())
	}
	balance, _ := h.store.FragmentBalance(context.Background(), playerID)
	if balance != 4 {
		t.Fatalf("fragment balance after retry = %d, want 4", balance)
	}
	entries, _ := h.store.ListLedger(context.Background(), playerID, "fragment", 20)
	if len(entries) != 2 {
		t.Fatalf("fragment ledger entries = %d, want 2", len(entries))
	}
}

func TestFragmentExchangeIsIdempotent(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "econ-exchange")
	csrf := h.csrfFor(playerID)
	seedDust(t, h, playerID, 100)

	rr := do(t, h, "POST", "/api/v1/fragments/exchange",
		map[string]any{"direction": "dust-to-fragments", "count": 2, "requestId": "req-exchange-1"},
		cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("exchange status = %d body=%s", rr.Code, rr.Body.String())
	}
	var body struct {
		Dust      int  `json:"dust"`
		Fragments int  `json:"fragments"`
		Already   bool `json:"already"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &body)
	if body.Dust != 80 || body.Fragments != 2 || body.Already {
		t.Fatalf("first exchange = %+v, want dust80/frag2", body)
	}
	// 重复请求：不重复扣款。
	rr = do(t, h, "POST", "/api/v1/fragments/exchange",
		map[string]any{"direction": "dust-to-fragments", "count": 2, "requestId": "req-exchange-1"},
		cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("repeat status = %d body=%s", rr.Code, rr.Body.String())
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &body)
	if body.Dust != 80 || body.Fragments != 2 || !body.Already {
		t.Fatalf("repeat exchange = %+v, want dust80/frag2 already", body)
	}
	// 反向兑换，余额同步。
	rr = do(t, h, "POST", "/api/v1/fragments/exchange",
		map[string]any{"direction": "fragments-to-dust", "count": 1, "requestId": "req-exchange-2"},
		cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("reverse status = %d body=%s", rr.Code, rr.Body.String())
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &body)
	if body.Dust != 90 || body.Fragments != 1 {
		t.Fatalf("reverse exchange = %+v, want dust90/frag1", body)
	}
	entries, _ := h.store.ListLedger(context.Background(), playerID, "fragment", 20)
	if len(entries) != 2 {
		t.Fatalf("fragment ledger entries = %d, want 2 (credit + spend)", len(entries))
	}
}

// P1-6：UR 仅来自开卡包与对战奖励；碎片兑换/分解等路径不产 UR 卡。
func TestNonPackPathsProduceNoURCards(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "ur-paths")
	csrf := h.csrfFor(playerID)
	seedDust(t, h, playerID, 500)
	seedFragments(t, h, playerID, 100)
	seedUserCardRows(t, h, playerID, "card-sr-01", 3)
	loadContent()

	countUR := func() int {
		rows, err := h.store.DB.QueryContext(context.Background(),
			`SELECT card_def_id FROM user_cards WHERE player_id = ?`, playerID)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		n := 0
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				t.Fatal(err)
			}
			if def, ok := cardsByID[id]; ok && def.Rarity == "UR" {
				n++
			}
		}
		return n
	}
	before := countUR()

	rr := do(t, h, "POST", "/api/v1/fragments/exchange",
		map[string]any{"direction": "dust-to-fragments", "count": 2, "requestId": "ur-path-1"}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("fragment exchange: %d %s", rr.Code, rr.Body.String())
	}
	rr = do(t, h, "POST", "/api/v1/collection/card-sr-01/decompose",
		map[string]any{"count": 1, "currency": "dust"}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("decompose: %d %s", rr.Code, rr.Body.String())
	}

	if after := countUR(); after != before {
		t.Fatalf("non-pack path produced UR cards: %d -> %d", before, after)
	}
}

// P1-7：S/A/B 包兑换取消每月 2 次上限，不设次数限制。
func TestExchangePackHasNoMonthlyCap(t *testing.T) {
	eng := &fakeEngine{gachaCards: []string{"N"}}
	h := newTestHandler(t, eng)
	cookie, csrf := sessionFlow(t, h)
	playerID := playerIDForCookie(t, h, cookie)
	seedDust(t, h, playerID, 1600) // S 包兑换 300 尘/张 × 4 张的余额

	for i := 0; i < 4; i++ {
		rr := do(t, h, "POST", "/api/v1/exchange",
			map[string]any{"pack_type": "S", "poi_id": "poi-sanfang"}, cookie, csrf)
		if rr.Code != http.StatusOK {
			t.Fatalf("exchange %d: %d %s（取消月度上限后应全部成功）", i, rr.Code, rr.Body.String())
		}
	}
}

// P1-7：服务端兑换改钱包后，cz_saves 镜像必须回写，客户端下一次存档 PUT 不得重复入账。
func TestExchangeSyncsCZMirrorWithoutDoubleCount(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "mirror-exchange")
	csrf := h.csrfFor(playerID)
	seedCZSave(t, h, playerID, map[string]any{
		"dust": 0, "fragments": 0, "dustMerged": true, "fragmentsMerged": true,
		"postcards": []string{}, "shopLevel": 1,
	})
	seedDust(t, h, playerID, 1000)

	rr := do(t, h, "POST", "/api/v1/fragments/exchange",
		map[string]any{"direction": "dust-to-fragments", "count": 1, "requestId": "mirror-1"}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("exchange: %d %s", rr.Code, rr.Body.String())
	}
	balance, _ := h.store.FragmentBalance(context.Background(), playerID)
	if balance != 1 {
		t.Fatalf("fragment balance = %d, want 1", balance)
	}
	// 镜像已回写：存档里的碎片等于钱包余额。
	data, _, err := h.store.CZSaveMap(context.Background(), playerID)
	if err != nil {
		t.Fatal(err)
	}
	if got := int(data["fragments"].(float64)); got != 1 {
		t.Fatalf("mirror fragments = %d, want 1（兑换后应回写镜像）", got)
	}
	// 客户端原样回传存档：不得再 +1。
	raw, _ := json.Marshal(data)
	if _, _, _, err := h.store.CZSavePutMerged(context.Background(), playerID, raw, nil, nil); err != nil {
		t.Fatal(err)
	}
	balance, _ = h.store.FragmentBalance(context.Background(), playerID)
	if balance != 1 {
		t.Fatalf("echo save double counted: balance = %d, want 1", balance)
	}
}

func TestFragmentExchangeConcurrentSameRequest(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "econ-concurrent")
	csrf := h.csrfFor(playerID)
	seedDust(t, h, playerID, 100)

	const workers = 6
	var wg sync.WaitGroup
	codes := make(chan int, workers)
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			rr := do(t, h, "POST", "/api/v1/fragments/exchange",
				map[string]any{"direction": "dust-to-fragments", "count": 1, "requestId": "req-concurrent-1"},
				cookie, csrf)
			codes <- rr.Code
		}()
	}
	wg.Wait()
	close(codes)
	for code := range codes {
		if code != http.StatusOK {
			t.Fatalf("concurrent exchange status = %d, want 200", code)
		}
	}
	dust, _ := h.store.TotalDust(context.Background(), playerID)
	fragments, _ := h.store.FragmentBalance(context.Background(), playerID)
	if dust != 90 || fragments != 1 {
		t.Fatalf("after concurrent retries = dust %d fragments %d, want 90/1", dust, fragments)
	}
	entries, _ := h.store.ListLedger(context.Background(), playerID, "fragment", 20)
	if len(entries) != 1 {
		t.Fatalf("fragment ledger entries = %d, want 1", len(entries))
	}
}
