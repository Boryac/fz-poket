package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"fzd/internal/battle"
)

func newBattleTestHandler(t *testing.T, eng *fakeEngine) *Handler {
	t.Helper()
	h := newTestHandler(t, eng)
	bank, err := battle.LoadQuestionBank()
	if err != nil {
		t.Fatalf("load battle bank: %v", err)
	}
	h.battleHub = newBattleHub(h.store, h.engine, bank)
	return h
}

func playerIDForCookie(t *testing.T, h *Handler, cookie string) string {
	t.Helper()
	rr := do(t, h, "GET", "/api/v1/bootstrap", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("bootstrap: %d %s", rr.Code, rr.Body.String())
	}
	var body struct {
		PlayerID string `json:"playerId"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	return body.PlayerID
}

func addBattleCard(t *testing.T, h *Handler, playerID, id string) {
	t.Helper()
	_, err := h.store.DB.Exec(
		`INSERT INTO user_cards (id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled)
		 VALUES (?, ?, NULL, 'card-sr-01', 'poi-sanfang', ?, 'pack', 1, 1)`,
		id, playerID, time.Now().Unix(),
	)
	if err != nil {
		t.Fatalf("add battle card: %v", err)
	}
}

func TestBattleConfigIsCamelCase(t *testing.T) {
	h := newBattleTestHandler(t, &fakeEngine{})
	cookie, _ := sessionFlow(t, h)
	rr := do(t, h, "GET", "/api/v1/battle/config", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("config: %d %s", rr.Code, rr.Body.String())
	}
	var body struct {
		Characters []struct {
			CategoryLabel string `json:"categoryLabel"`
		} `json:"characters"`
		StakeRules []struct {
			Rarity string `json:"rarity"`
		} `json:"stakeRules"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if len(body.Characters) == 0 || body.Characters[0].CategoryLabel == "" {
		t.Fatalf("characters missing categoryLabel: %+v", body.Characters)
	}
	if len(body.StakeRules) != 4 || body.StakeRules[0].Rarity != "N" {
		t.Fatalf("stakeRules = %+v", body.StakeRules)
	}
}

func TestBattleQueueMatchesTwoPlayers(t *testing.T) {
	h := newBattleTestHandler(t, &fakeEngine{})
	cookie1, csrf1 := sessionFlow(t, h)
	cookie2, csrf2 := sessionFlow(t, h)
	p1 := playerIDForCookie(t, h, cookie1)
	p2 := playerIDForCookie(t, h, cookie2)
	addBattleCard(t, h, p1, "uc-api-a")
	addBattleCard(t, h, p2, "uc-api-b")

	c1, d1 := h.battleHub.Attach(p1)
	c2, d2 := h.battleHub.Attach(p2)
	defer d1()
	defer d2()
	_ = c1
	_ = c2

	payload := map[string]any{
		"characterId": "",
		"stake":       []map[string]any{{"cardDefId": "card-sr-01", "copies": 1}},
	}
	rr := do(t, h, "POST", "/api/v1/battle/queue", payload, cookie1, csrf1)
	if rr.Code != http.StatusOK {
		t.Fatalf("p1 queue: %d %s", rr.Code, rr.Body.String())
	}
	rr = do(t, h, "POST", "/api/v1/battle/queue", payload, cookie2, csrf2)
	if rr.Code != http.StatusOK {
		t.Fatalf("p2 queue: %d %s", rr.Code, rr.Body.String())
	}

	h.battleHub.mu.Lock()
	var ar *activeRoom
	for _, room := range h.battleHub.rooms {
		ar = room
	}
	ar.room.Tick(time.Now().Add(12 * time.Second))
	ar.room.Tick(time.Now().Add(15 * time.Second))
	h.battleHub.mu.Unlock()
	if ar == nil {
		t.Fatal("expected a room after two queued players")
	}
	if ar.room.Players[0].Stake.Rarity != "SR" || ar.room.Players[1].Stake.Rarity != "SR" {
		t.Fatalf("stakes not carried into room")
	}

	h.battleHub.mu.Lock()
	ar.room.Tick(time.Now().Add(12 * time.Second))
	ar.room.Tick(time.Now().Add(15 * time.Second))
	h.battleHub.mu.Unlock()
	if ar.room.Phase != battle.PhaseQuestion || ar.room.Current == nil {
		t.Fatalf("expected question, got %s", ar.room.Phase)
	}
	active := ar.room.Current.Turn
	playerID := ar.players[active]
	questionID := ar.room.Current.Question.ID
	answer := ar.room.Current.Question.Answer
	if err := h.battleHub.Answer(playerID, ar.room.ID, questionID, ar.room.Round, answer); err != nil {
		t.Fatalf("answer: %v", err)
	}
	if ar.room.Players[active].Score < 10 {
		t.Fatalf("score after correct answer = %d, want >= 10", ar.room.Players[active].Score)
	}

	loser := 1 - active
	_ = h.battleHub.Forfeit(ar.players[loser], ar.room.ID)
	if !ar.room.Finished || ar.room.Winner == nil || *ar.room.Winner != active {
		t.Fatalf("forfeit result winner=%v finished=%v", ar.room.Winner, ar.room.Finished)
	}
	_ = context.Background()
}

// P0-3 故障注入：结算连续失败 3 次后强制 AbandonBattleMatch，
// 释放内存房间/playerRoom、DB playing 行与 battle_stakes，赌注卡可再次使用。
func TestBattleSettleFailureForcesAbandon(t *testing.T) {
	h := newBattleTestHandler(t, &fakeEngine{})
	cookie1, csrf1 := sessionFlow(t, h)
	cookie2, csrf2 := sessionFlow(t, h)
	p1 := playerIDForCookie(t, h, cookie1)
	p2 := playerIDForCookie(t, h, cookie2)
	addBattleCard(t, h, p1, "uc-api-a")
	addBattleCard(t, h, p2, "uc-api-b")

	c1, d1 := h.battleHub.Attach(p1)
	c2, d2 := h.battleHub.Attach(p2)
	defer d1()
	defer d2()

	payload := map[string]any{
		"characterId": "",
		"stake":       []map[string]any{{"cardDefId": "card-sr-01", "copies": 1}},
	}
	do(t, h, "POST", "/api/v1/battle/queue", payload, cookie1, csrf1)
	do(t, h, "POST", "/api/v1/battle/queue", payload, cookie2, csrf2)

	h.battleHub.mu.Lock()
	var ar *activeRoom
	for _, room := range h.battleHub.rooms {
		ar = room
	}
	ar.room.Tick(time.Now().Add(12 * time.Second))
	ar.room.Tick(time.Now().Add(15 * time.Second))
	matchID := ar.room.ID
	h.battleHub.mu.Unlock()

	// 故障注入：任何 user_cards 删除都 ABORT，使 SettleBattle 的败者卡销毁失败。
	if _, err := h.store.DB.Exec(`
		CREATE TRIGGER fail_battle_settle BEFORE DELETE ON user_cards
		BEGIN SELECT RAISE(ABORT, 'injected settle failure'); END`); err != nil {
		t.Fatalf("install fault trigger: %v", err)
	}

	// 先答一题再认输：确保结算为胜/负（会执行败者卡删除，从而触发故障）。
	h.battleHub.mu.Lock()
	ar.room.Tick(time.Now().Add(12 * time.Second))
	ar.room.Tick(time.Now().Add(15 * time.Second))
	h.battleHub.mu.Unlock()
	active := ar.room.Current.Turn
	if err := h.battleHub.Answer(ar.players[active], ar.room.ID, ar.room.Current.Question.ID, ar.room.Round, ar.room.Current.Question.Answer); err != nil {
		t.Fatalf("answer: %v", err)
	}
	loser := 1 - active
	if err := h.battleHub.Forfeit(ar.players[loser], ar.room.ID); err != nil {
		t.Fatalf("forfeit: %v", err)
	}

	// 后台 tick 每 200ms 重试；连续 3 次失败后立即释放房间。
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		h.battleHub.mu.Lock()
		_, roomLeft := h.battleHub.rooms[matchID]
		_, p1Left := h.battleHub.playerRoom[p1]
		_, p2Left := h.battleHub.playerRoom[p2]
		h.battleHub.mu.Unlock()
		if !roomLeft && !p1Left && !p2Left {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}

	h.battleHub.mu.Lock()
	_, roomLeft := h.battleHub.rooms[matchID]
	_, p1Left := h.battleHub.playerRoom[p1]
	_, p2Left := h.battleHub.playerRoom[p2]
	h.battleHub.mu.Unlock()
	if roomLeft || p1Left || p2Left {
		t.Fatalf("内存房间未释放: room=%v playerRoom=%v/%v", roomLeft, p1Left, p2Left)
	}

	var stakes int
	if err := h.store.DB.QueryRow(`SELECT COUNT(*) FROM battle_stakes WHERE match_id = ?`, matchID).Scan(&stakes); err != nil {
		t.Fatal(err)
	}
	if stakes != 0 {
		t.Fatalf("battle_stakes = %d, want 0（赌注应解锁）", stakes)
	}
	var status string
	if err := h.store.DB.QueryRow(`SELECT status FROM battle_matches WHERE id = ?`, matchID).Scan(&status); err != nil {
		t.Fatal(err)
	}
	if status != "abandoned" {
		t.Fatalf("match status = %q, want abandoned", status)
	}
	var cards int
	if err := h.store.DB.QueryRow(`SELECT COUNT(*) FROM user_cards WHERE id IN ('uc-api-a','uc-api-b')`).Scan(&cards); err != nil {
		t.Fatal(err)
	}
	if cards != 2 {
		t.Fatalf("赌注卡被销毁: %d, want 2（放弃对局不应删卡）", cards)
	}

	for _, client := range []*battleClient{c1, c2} {
		view := waitForMatchEnd(t, client, 3*time.Second)
		if view.Outcome != "abandoned" || view.MatchID != matchID {
			t.Fatalf("matchEnd = %+v, want abandoned", view)
		}
	}
}

func waitForMatchEnd(t *testing.T, client *battleClient, timeout time.Duration) battleResultView {
	t.Helper()
	deadline := time.After(timeout)
	for {
		select {
		case raw := <-client.ch:
			var evt struct {
				Type string          `json:"type"`
				Data json.RawMessage `json:"data"`
			}
			if err := json.Unmarshal(raw, &evt); err != nil {
				t.Fatalf("event json: %v", err)
			}
			if evt.Type != "matchEnd" {
				continue
			}
			var view battleResultView
			if err := json.Unmarshal(evt.Data, &view); err != nil {
				t.Fatalf("matchEnd json: %v", err)
			}
			return view
		case <-deadline:
			t.Fatal("timed out waiting for matchEnd")
		}
	}
}

// 审计 §3：断线 20 秒自动判负——超时后对局结束，赌注释放。
func TestBattleDisconnectForfeitsAfterGrace(t *testing.T) {
	h := newBattleTestHandler(t, &fakeEngine{})
	cookie1, csrf1 := sessionFlow(t, h)
	cookie2, csrf2 := sessionFlow(t, h)
	p1 := playerIDForCookie(t, h, cookie1)
	p2 := playerIDForCookie(t, h, cookie2)
	addBattleCard(t, h, p1, "uc-api-a")
	addBattleCard(t, h, p2, "uc-api-b")

	c1, d1 := h.battleHub.Attach(p1)
	_, d2 := h.battleHub.Attach(p2)
	defer d1()
	_ = c1

	payload := map[string]any{
		"characterId": "",
		"stake":       []map[string]any{{"cardDefId": "card-sr-01", "copies": 1}},
	}
	do(t, h, "POST", "/api/v1/battle/queue", payload, cookie1, csrf1)
	do(t, h, "POST", "/api/v1/battle/queue", payload, cookie2, csrf2)

	h.battleHub.mu.Lock()
	var ar *activeRoom
	for _, room := range h.battleHub.rooms {
		ar = room
	}
	ar.room.Tick(time.Now().Add(12 * time.Second))
	ar.room.Tick(time.Now().Add(15 * time.Second))
	matchID := ar.room.ID
	h.battleHub.mu.Unlock()

	// 让对局进入进行中，再断开 P2 的连接。
	h.battleHub.mu.Lock()
	ar.room.Tick(time.Now().Add(12 * time.Second))
	ar.room.Tick(time.Now().Add(15 * time.Second))
	h.battleHub.mu.Unlock()
	d2() // P2 掉线，标记 disconnectedAt

	// 等待 20s 宽限后的自动判负与结算。
	deadline := time.Now().Add(35 * time.Second)
	settled := false
	for time.Now().Before(deadline) {
		h.battleHub.mu.Lock()
		settled = ar.settled || ar.room.Finished
		h.battleHub.mu.Unlock()
		if settled {
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	if !settled {
		t.Fatal("断线 20s 后未自动判负结算")
	}

	// 赌注释放：battle_stakes 清空，对局落库为 cancelled/abandoned 之外的结算态。
	var stakes int
	if err := h.store.DB.QueryRow(`SELECT COUNT(*) FROM battle_stakes WHERE match_id = ?`, matchID).Scan(&stakes); err != nil {
		t.Fatal(err)
	}
	if stakes != 0 {
		t.Fatalf("断线判负后 battle_stakes = %d, want 0", stakes)
	}
}

// P1-12：writeBattleError 不回传内部错误原文，仅返回脱敏错误码。
func TestWriteBattleErrorSanitizesInternalText(t *testing.T) {
	rr := httptest.NewRecorder()
	writeBattleError(rr, errors.New("internal db secret: connection refused at 127.0.0.1"))
	body := rr.Body.String()
	if strings.Contains(body, "connection refused") || strings.Contains(body, "internal db secret") {
		t.Fatalf("内部错误原文泄漏: %s", body)
	}
	if !strings.Contains(body, "battle_failed") {
		t.Fatalf("应返回脱敏错误码 battle_failed: %s", body)
	}
}

// P1-12：battleAPIError 的业务错误码/文案正常透传。
func TestWriteBattleErrorKeepsBattleAPIError(t *testing.T) {
	rr := httptest.NewRecorder()
	writeBattleError(rr, newBattleError(http.StatusConflict, "battle_answer_rejected", "答题已截止"))
	body := rr.Body.String()
	if !strings.Contains(body, "battle_answer_rejected") || !strings.Contains(body, "答题已截止") {
		t.Fatalf("业务错误未透传: %s", body)
	}
}

// P1-11：结算的引擎 HTTP 调用在锁外执行，不阻塞其他对局的接口。
func TestSettleEngineCallDoesNotBlockOtherRequests(t *testing.T) {
	eng := &fakeEngine{gachaCards: []string{"N"}, rewardDelay: 300 * time.Millisecond}
	h := newBattleTestHandler(t, eng)
	cookie1, csrf1 := sessionFlow(t, h)
	cookie2, csrf2 := sessionFlow(t, h)
	p1 := playerIDForCookie(t, h, cookie1)
	p2 := playerIDForCookie(t, h, cookie2)
	addBattleCard(t, h, p1, "uc-api-a")
	addBattleCard(t, h, p2, "uc-api-b")

	c1, d1 := h.battleHub.Attach(p1)
	c2, d2 := h.battleHub.Attach(p2)
	defer d1()
	defer d2()
	_ = c1
	_ = c2

	payload := map[string]any{
		"characterId": "",
		"stake":       []map[string]any{{"cardDefId": "card-sr-01", "copies": 1}},
	}
	do(t, h, "POST", "/api/v1/battle/queue", payload, cookie1, csrf1)
	do(t, h, "POST", "/api/v1/battle/queue", payload, cookie2, csrf2)

	h.battleHub.mu.Lock()
	var ar *activeRoom
	for _, room := range h.battleHub.rooms {
		ar = room
	}
	ar.room.Tick(time.Now().Add(12 * time.Second))
	ar.room.Tick(time.Now().Add(15 * time.Second))
	h.battleHub.mu.Unlock()

	h.battleHub.mu.Lock()
	ar.room.Tick(time.Now().Add(12 * time.Second))
	ar.room.Tick(time.Now().Add(15 * time.Second))
	h.battleHub.mu.Unlock()
	active := ar.room.Current.Turn
	if err := h.battleHub.Answer(ar.players[active], ar.room.ID, ar.room.Current.Question.ID, ar.room.Round, ar.room.Current.Question.Answer); err != nil {
		t.Fatalf("answer: %v", err)
	}
	loser := 1 - active
	if err := h.battleHub.Forfeit(ar.players[loser], ar.room.ID); err != nil {
		t.Fatalf("forfeit: %v", err)
	}

	// 结算引擎调用耗时 300ms：期间其他接口必须不被阻塞。
	start := time.Now()
	rr := do(t, h, "GET", "/api/v1/battle/config", nil, cookie1, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("config during settle: %d %s", rr.Code, rr.Body.String())
	}
	if elapsed := time.Since(start); elapsed > 150*time.Millisecond {
		t.Fatalf("battle config blocked by settle engine call: %v", elapsed)
	}

	// 结算最终完成。
	deadline := time.Now().Add(3 * time.Second)
	settled := false
	for time.Now().Before(deadline) {
		h.battleHub.mu.Lock()
		settled = ar.settled
		h.battleHub.mu.Unlock()
		if settled {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if !settled {
		t.Fatal("settlement did not complete within 3s")
	}
}

// P1-17：匹配从队列随机取人，不再按入队先后（FIFO）。
func TestQueueMatchesRandomly(t *testing.T) {
	matched := map[string]int{}
	const rounds = 24
	for i := 0; i < rounds; i++ {
		h := newBattleTestHandler(t, &fakeEngine{})
		cookies := make([]string, 4)
		csrfs := make([]string, 4)
		ids := make([]string, 4)
		for j := 0; j < 4; j++ {
			cookies[j], csrfs[j] = sessionFlow(t, h)
			ids[j] = playerIDForCookie(t, h, cookies[j])
			addBattleCard(t, h, ids[j], fmt.Sprintf("uc-rnd-%d-%d", i, j))
		}
		payload := map[string]any{
			"characterId": "",
			"stake":       []map[string]any{{"cardDefId": "card-sr-01", "copies": 1}},
		}
		for j := 0; j < 3; j++ {
			c, d := h.battleHub.Attach(ids[j])
			defer d()
			_ = c
			do(t, h, "POST", "/api/v1/battle/queue", payload, cookies[j], csrfs[j])
		}
		c4, d4 := h.battleHub.Attach(ids[3])
		defer d4()
		_ = c4
		do(t, h, "POST", "/api/v1/battle/queue", payload, cookies[3], csrfs[3])

		h.battleHub.mu.Lock()
		var ar *activeRoom
		for _, room := range h.battleHub.rooms {
			ar = room
		}
		h.battleHub.mu.Unlock()
		if ar == nil {
			t.Fatalf("round %d: 第 4 人入队后没有房间", i)
		}
		matched[ar.players[0]]++ // players[0] 是匹配到的对手
	}
	if len(matched) < 2 {
		t.Fatalf("24 次匹配只命中一个对手（仍是 FIFO）: %v", matched)
	}
}

func TestBattleConcurrentJoinQueueRace(t *testing.T) {
	h := newBattleTestHandler(t, &fakeEngine{})
	const n = 6
	cookies := make([]string, n)
	csrfs := make([]string, n)
	ids := make([]string, n)
	for i := 0; i < n; i++ {
		cookies[i], csrfs[i] = sessionFlow(t, h)
		ids[i] = playerIDForCookie(t, h, cookies[i])
		addBattleCard(t, h, ids[i], fmt.Sprintf("uc-conc-%d", i))
		_, detach := h.battleHub.Attach(ids[i])
		defer detach()
	}

	payload := map[string]any{
		"characterId": "",
		"stake":       []map[string]any{{"cardDefId": "card-sr-01", "copies": 1}},
	}
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			rr := do(t, h, "POST", "/api/v1/battle/queue", payload, cookies[idx], csrfs[idx])
			if rr.Code != http.StatusOK {
				t.Errorf("player %d queue status=%d body=%s", idx, rr.Code, rr.Body.String())
			}
		}(i)
	}
	wg.Wait()

	h.battleHub.mu.Lock()
	roomCount := len(h.battleHub.rooms)
	mappedCount := len(h.battleHub.playerRoom)
	h.battleHub.mu.Unlock()
	if roomCount != n/2 || mappedCount != n {
		t.Fatalf("expected %d rooms and %d mapped players, got rooms=%d mapped=%d", n/2, n, roomCount, mappedCount)
	}
}

func TestBattleBotTimeoutAndNoDBPollution(t *testing.T) {
	h := newBattleTestHandler(t, &fakeEngine{})
	h.battleHub.mu.Lock()
	h.battleHub.botTimeout = 150 * time.Millisecond
	h.battleHub.mu.Unlock()

	cookie, csrf := sessionFlow(t, h)
	pid := playerIDForCookie(t, h, cookie)
	addBattleCard(t, h, pid, "uc-bot-1")
	_, detach := h.battleHub.Attach(pid)
	defer detach()

	payload := map[string]any{
		"characterId": "",
		"stake":       []map[string]any{{"cardDefId": "card-sr-01", "copies": 1}},
	}
	rr := do(t, h, "POST", "/api/v1/battle/queue", payload, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("queue status=%d body=%s", rr.Code, rr.Body.String())
	}

	deadline := time.Now().Add(3 * time.Second)
	var matchID string
	for time.Now().Before(deadline) {
		h.battleHub.mu.Lock()
		matchID = h.battleHub.playerRoom[pid]
		h.battleHub.mu.Unlock()
		if matchID != "" {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if matchID == "" {
		t.Fatal("expected AI bot match after timeout")
	}

	h.battleHub.mu.Lock()
	ar := h.battleHub.rooms[matchID]
	hasBot := ar != nil && ar.bot != nil && strings.HasPrefix(ar.players[1], "bot-")
	botID := ""
	if ar != nil {
		botID = ar.players[1]
	}
	h.battleHub.mu.Unlock()
	if !hasBot {
		t.Fatalf("expected bot room, got ar=%+v", ar)
	}

	// Verify bot was never inserted into players or battle_stakes
	var cnt int
	if err := h.store.DB.QueryRow(`SELECT COUNT(*) FROM players WHERE id = ?`, botID).Scan(&cnt); err != nil || cnt != 0 {
		t.Fatalf("bot should not exist in players table: cnt=%d err=%v", cnt, err)
	}
	if err := h.store.DB.QueryRow(`SELECT COUNT(*) FROM battle_stakes WHERE player_id = ?`, botID).Scan(&cnt); err != nil || cnt != 0 {
		t.Fatalf("bot should not exist in battle_stakes table: cnt=%d err=%v", cnt, err)
	}
}

func TestBattlePartnerShopUnlockAndDuplicateGuard(t *testing.T) {
	h := newBattleTestHandler(t, &fakeEngine{})
	cookie, csrf := sessionFlow(t, h)
	pid := playerIDForCookie(t, h, cookie)
	addBattleCard(t, h, pid, "uc-partner-1")
	_, detach := h.battleHub.Attach(pid)
	defer detach()

	// 1. 未兑换伙伴入队应被 403 拦截
	rr := do(t, h, "POST", "/api/v1/battle/queue", map[string]any{
		"characterId": "rongrong",
		"stake":       []map[string]any{{"cardDefId": "card-sr-01", "copies": 1}},
	}, cookie, csrf)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for locked character, got %d %s", rr.Code, rr.Body.String())
	}

	// 2. 给予 4000 坊巷尘并在商店兑换 partner-rongrong (3600 尘)
	seedDust(t, h, pid, 4000)
	rr = do(t, h, "POST", "/api/v1/shop/purchase", map[string]any{"itemId": "partner-rongrong"}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("purchase partner failed: %d %s", rr.Code, rr.Body.String())
	}

	// 3. 重复兑换同伙伴应返回 409 already_owned
	rr = do(t, h, "POST", "/api/v1/shop/purchase", map[string]any{"itemId": "partner-rongrong"}, cookie, csrf)
	if rr.Code != http.StatusConflict {
		t.Fatalf("expected 409 for duplicate partner purchase, got %d %s", rr.Code, rr.Body.String())
	}

	// 4. battle/config 应返回 unlockedCharacters: ["rongrong"]
	rr = do(t, h, "GET", "/api/v1/battle/config", nil, cookie, "")
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), `"rongrong"`) {
		t.Fatalf("expected rongrong in unlockedCharacters, got %d %s", rr.Code, rr.Body.String())
	}

	// 5. 已解锁伙伴入队成功
	rr = do(t, h, "POST", "/api/v1/battle/queue", map[string]any{
		"characterId": "rongrong",
		"stake":       []map[string]any{{"cardDefId": "card-sr-01", "copies": 1}},
	}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200 after unlock, got %d %s", rr.Code, rr.Body.String())
	}
}
