package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"adminserver/internal/edgeclient"
	"adminserver/internal/security"
	"adminserver/internal/store"
)

func setupTestAdmin(t *testing.T, allowlist string) (*Handler, *store.Store, http.Handler) {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "admin.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	if err := st.SeedSuperAdmin(t.Context(), "super_test", "Passw0rd!123", "Super"); err != nil {
		t.Fatal(err)
	}
	// Mock edge internal server
	mockEdge := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/internal/admin/liveops/odds/engine":
			_, _ = w.Write([]byte(`{"version":"2026-12-07.1","overridden":false,"effective":{"S":{"N":0.842,"R":0.1,"SR":0.055,"SSR":0.002,"UR":0.001}},"defaults":{}}`))
		case "/internal/admin/liveops/odds/override":
			_, _ = w.Write([]byte(`{"version":"20261209.1","overridden":true,"effective":{"B":{"N":0.5,"R":0.3,"SR":0.2}}}`))
		default:
			_, _ = w.Write([]byte(`{"ok":true}`))
		}
	}))
	t.Cleanup(mockEdge.Close)

	h := New(st, edgeclient.New(mockEdge.URL, "sec"), "", allowlist)
	return h, st, h.Routes()
}

func TestTOTPFlowLockoutRBACAndAudit(t *testing.T) {
	_, st, router := setupTestAdmin(t, "")

	// 1. Wrong password 5 times locks account
	for i := 0; i < 5; i++ {
		b, _ := json.Marshal(map[string]string{"username": "super_test", "password": "wrong"})
		req := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewReader(b))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if i < 4 && rec.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d expected 401, got %d", i+1, rec.Code)
		}
		if i == 4 && rec.Code != http.StatusTooManyRequests {
			t.Fatalf("attempt 5 expected 429 lockout, got %d", rec.Code)
		}
	}

	// Reset lockout via re-seed and do real login + TOTP bind
	_ = st.SeedSuperAdmin(t.Context(), "super_test", "Passw0rd!123", "Super")
	b, _ := json.Marshal(map[string]string{"username": "super_test", "password": "Passw0rd!123"})
	loginReq := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewReader(b))
	loginRec := httptest.NewRecorder()
	router.ServeHTTP(loginRec, loginReq)
	if loginRec.Code != http.StatusOK {
		t.Fatalf("login failed: %d %s", loginRec.Code, loginRec.Body.String())
	}
	var loginRes struct {
		MFATicket string `json:"mfaTicket"`
		Secret    string `json:"secret"`
		TOTPSetup bool   `json:"totpSetup"`
	}
	_ = json.Unmarshal(loginRec.Body.Bytes(), &loginRes)
	if !loginRes.TOTPSetup || loginRes.Secret == "" {
		t.Fatalf("expected totpSetup with secret")
	}

	code, err := security.GenerateTOTPCode(loginRes.Secret, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	vBody, _ := json.Marshal(map[string]string{"mfaTicket": loginRes.MFATicket, "code": code})
	vReq := httptest.NewRequest(http.MethodPost, "/api/auth/totp/verify", bytes.NewReader(vBody))
	vRec := httptest.NewRecorder()
	router.ServeHTTP(vRec, vReq)
	if vRec.Code != http.StatusOK {
		t.Fatalf("totp verify failed: %d %s", vRec.Code, vRec.Body.String())
	}
	var vRes struct {
		CSRFToken string `json:"csrfToken"`
	}
	_ = json.Unmarshal(vRec.Body.Bytes(), &vRes)
	cookies := vRec.Result().Cookies()

	// 2. High-risk odds hotfix requires confirmPhrase & writes audit log
	badOdds, _ := json.Marshal(map[string]any{
		"B": map[string]float64{"N": 0.5, "R": 0.3, "SR": 0.2},
		"summary": "test",
		"confirmPhrase": "WRONG",
	})
	oReq := httptest.NewRequest(http.MethodPost, "/api/liveops/odds/publish", bytes.NewReader(badOdds))
	oReq.Header.Set("X-Admin-CSRF", vRes.CSRFToken)
	for _, c := range cookies {
		oReq.AddCookie(c)
	}
	oRec := httptest.NewRecorder()
	router.ServeHTTP(oRec, oReq)
	if oRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on wrong confirm phrase, got %d", oRec.Code)
	}

	goodOdds, _ := json.Marshal(map[string]any{
		"B": map[string]float64{"N": 0.5, "R": 0.3, "SR": 0.2},
		"summary": "调高SR",
		"confirmPhrase": "CONFIRM-HOTFIX",
	})
	oReq2 := httptest.NewRequest(http.MethodPost, "/api/liveops/odds/publish", bytes.NewReader(goodOdds))
	oReq2.Header.Set("X-Admin-CSRF", vRes.CSRFToken)
	for _, c := range cookies {
		oReq2.AddCookie(c)
	}
	oRec2 := httptest.NewRecorder()
	router.ServeHTTP(oRec2, oReq2)
	if oRec2.Code != http.StatusOK {
		t.Fatalf("expected 200 on valid odds publish, got %d: %s", oRec2.Code, oRec2.Body.String())
	}

	logs, err := st.ListAuditLogs(t.Context(), "liveops", "", "", 10)
	if err != nil || len(logs) == 0 {
		t.Fatalf("expected audit log entry for liveops, got %d err=%v", len(logs), err)
	}

	// 3. Create auditor user and verify RBAC blocks write operations (403)
	aud, err := st.CreateAdminUser(t.Context(), "auditor1", "Audit", "Passw0rd!123", "auditor")
	if err != nil {
		t.Fatal(err)
	}
	audTok, audCSRF, err := st.CreateSession(t.Context(), aud.ID, "127.0.0.1", "test")
	if err != nil {
		t.Fatal(err)
	}
	forbidReq := httptest.NewRequest(http.MethodPost, "/api/liveops/odds/publish", bytes.NewReader(goodOdds))
	forbidReq.Header.Set("X-Admin-CSRF", audCSRF)
	forbidReq.AddCookie(&http.Cookie{Name: "fz_admin_session", Value: audTok})
	forbidRec := httptest.NewRecorder()
	router.ServeHTTP(forbidRec, forbidReq)
	if forbidRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for auditor writing liveops, got %d", forbidRec.Code)
	}
}

func TestIPAllowlistHidesPortalWith404(t *testing.T) {
	_, _, router := setupTestAdmin(t, "10.10.0.0/16")
	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	req.RemoteAddr = "203.0.113.5:12345"
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for non-allowlisted IP, got %d", rec.Code)
	}
}
