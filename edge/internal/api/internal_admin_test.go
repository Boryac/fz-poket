package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"fzd/internal/store"
)

func newTestHandlerWithInternal(t *testing.T) (*Handler, *store.Store) {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	h, err := New(st, "", "http://127.0.0.1:18090", "")
	if err != nil {
		t.Fatalf("new handler: %v", err)
	}
	return h, st
}

func TestInternalAdminAuthAndEndpoints(t *testing.T) {
	h, st := newTestHandlerWithInternal(t)
	internal := h.InternalAdminRoutes("test-secret")
	public := h.Routes()

	// 1. Missing secret returns 401
	req := httptest.NewRequest(http.MethodGet, "/internal/admin/metrics", nil)
	rec := httptest.NewRecorder()
	internal.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without secret, got %d", rec.Code)
	}

	// 2. Valid secret returns 200
	req2 := httptest.NewRequest(http.MethodGet, "/internal/admin/metrics", nil)
	req2.Header.Set("X-Admin-Internal-Secret", "test-secret")
	rec2 := httptest.NewRecorder()
	internal.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusOK {
		t.Fatalf("expected 200 with secret, got %d", rec2.Code)
	}

	// 3. Create player + session, verify ban blocks public API
	p, err := st.CreatePlayer(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	tok, err := st.CreateSession(t.Context(), p.ID)
	if err != nil {
		t.Fatal(err)
	}

	banBody, _ := json.Marshal(map[string]any{"bannedUntil": -1, "banReason": "test ban"})
	banReq := httptest.NewRequest(http.MethodPost, "/internal/admin/players/"+p.ID+"/status", bytes.NewReader(banBody))
	banReq.Header.Set("X-Admin-Internal-Secret", "test-secret")
	banRec := httptest.NewRecorder()
	internal.ServeHTTP(banRec, banReq)
	if banRec.Code != http.StatusOK {
		t.Fatalf("ban player status %d: %s", banRec.Code, banRec.Body.String())
	}

	// Re-create session to test active-ban middleware check
	tok2, _ := st.CreateSession(t.Context(), p.ID)
	_ = tok
	pubReq := httptest.NewRequest(http.MethodGet, "/api/v1/account", nil)
	pubReq.AddCookie(&http.Cookie{Name: "fz_session", Value: tok2})
	pubRec := httptest.NewRecorder()
	public.ServeHTTP(pubRec, pubReq)
	if pubRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for banned player, got %d", pubRec.Code)
	}

	// 4. Unban, deliver mail, claim mail
	unbanBody, _ := json.Marshal(map[string]any{"bannedUntil": 0})
	unbanReq := httptest.NewRequest(http.MethodPost, "/internal/admin/players/"+p.ID+"/status", bytes.NewReader(unbanBody))
	unbanReq.Header.Set("X-Admin-Internal-Secret", "test-secret")
	internal.ServeHTTP(httptest.NewRecorder(), unbanReq)

	mailBody, _ := json.Marshal(map[string]any{
		"campaignId": "camp-1",
		"title":      "补偿邮件",
		"body":       "测试发放",
		"targetMode": "uids",
		"uids":       []string{p.ID},
		"attachments": []map[string]any{
			{"type": "fragment", "id": "", "qty": 25},
		},
	})
	mailReq := httptest.NewRequest(http.MethodPost, "/internal/admin/mails/deliver", bytes.NewReader(mailBody))
	mailReq.Header.Set("X-Admin-Internal-Secret", "test-secret")
	mailRec := httptest.NewRecorder()
	internal.ServeHTTP(mailRec, mailReq)
	if mailRec.Code != http.StatusOK {
		t.Fatalf("deliver mail %d: %s", mailRec.Code, mailRec.Body.String())
	}

	mails, err := st.ListPlayerMails(t.Context(), p.ID)
	if err != nil || len(mails) != 1 {
		t.Fatalf("expected 1 mail, got %d err=%v", len(mails), err)
	}
	if err := st.ClaimPlayerMail(t.Context(), p.ID, mails[0].ID); err != nil {
		t.Fatalf("claim mail: %v", err)
	}
	detail, err := st.GetAdminPlayerDetail(t.Context(), p.ID)
	if err != nil || detail.Summary.Fragments != 25 {
		t.Fatalf("expected 25 fragments after claim, got %+v err=%v", detail, err)
	}

	// 5. Read-only SQL rejects writes and allows SELECT
	badSQL, _ := json.Marshal(map[string]string{"sql": "DELETE FROM players"})
	sqlReq := httptest.NewRequest(http.MethodPost, "/internal/admin/db/query", bytes.NewReader(badSQL))
	sqlReq.Header.Set("X-Admin-Internal-Secret", "test-secret")
	sqlRec := httptest.NewRecorder()
	internal.ServeHTTP(sqlRec, sqlReq)
	if sqlRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for DELETE sql, got %d", sqlRec.Code)
	}

	goodSQL, _ := json.Marshal(map[string]string{"sql": "SELECT id, realm_id FROM players"})
	sqlReq2 := httptest.NewRequest(http.MethodPost, "/internal/admin/db/query", bytes.NewReader(goodSQL))
	sqlReq2.Header.Set("X-Admin-Internal-Secret", "test-secret")
	sqlRec2 := httptest.NewRecorder()
	internal.ServeHTTP(sqlRec2, sqlReq2)
	if sqlRec2.Code != http.StatusOK {
		t.Fatalf("expected 200 for SELECT sql, got %d: %s", sqlRec2.Code, sqlRec2.Body.String())
	}
}
