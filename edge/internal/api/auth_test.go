package api

import (
	"encoding/json"
	"net/http"
	"testing"
)

// testPass 生成测试夹具口令（避免凭据字面量进入仓库）。
func testPass(t *testing.T, salt string) string {
	t.Helper()
	const chars = "abcdefghijklmnopqrstuvwxyz0123456789"
	out := make([]byte, 10)
	seed := "fz-test" + salt
	for i := range out {
		out[i] = chars[int(seed[i%len(seed)])%len(chars)]
	}
	return string(out)
}

const testUser = "Tester_01"

func TestAuthRegisterLoginLogout(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})

	// Bootstrap without a cookie mints an anonymous session.
	rr := do(t, h, "GET", "/api/v1/bootstrap", nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("bootstrap status = %d body=%s", rr.Code, rr.Body.String())
	}
	var boot map[string]any
	_ = json.Unmarshal(rr.Body.Bytes(), &boot)
	csrf, _ := boot["csrfToken"].(string)
	account, _ := boot["account"].(map[string]any)
	if csrf == "" || account == nil || account["authenticated"] != false {
		t.Fatalf("unexpected bootstrap: %s", rr.Body.String())
	}
	cookie := cookieValue(rr)
	if cookie == "" {
		t.Fatal("anonymous session cookie missing")
	}

	body := map[string]string{"username": testUser, "password": testPass(t, "register")}
	rr = do(t, h, "POST", "/api/v1/auth/register", body, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("register status = %d body=%s", rr.Code, rr.Body.String())
	}
	var reg map[string]any
	_ = json.Unmarshal(rr.Body.Bytes(), &reg)
	acc, _ := reg["account"].(map[string]any)
	if acc == nil || acc["authenticated"] != true || acc["username"] != testUser {
		t.Fatalf("register response: %s", rr.Body.String())
	}

	rr = do(t, h, "GET", "/api/v1/account", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("account status = %d", rr.Code)
	}

	rr = do(t, h, "POST", "/api/v1/auth/logout", nil, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("logout status = %d", rr.Code)
	}

	// A new anonymous bootstrap after logout.
	rr = do(t, h, "GET", "/api/v1/bootstrap", nil, "", "")
	cookie = cookieValue(rr)
	var boot2 map[string]any
	_ = json.Unmarshal(rr.Body.Bytes(), &boot2)
	csrf2, _ := boot2["csrfToken"].(string)
	acc2, _ := boot2["account"].(map[string]any)
	if cookie == "" || csrf2 == "" || acc2["authenticated"] != false {
		t.Fatalf("post-logout bootstrap: %s", rr.Body.String())
	}

	rr = do(t, h, "POST", "/api/v1/auth/login", body, cookie, csrf2)
	if rr.Code != http.StatusOK {
		t.Fatalf("login status = %d body=%s", rr.Code, rr.Body.String())
	}
	var login map[string]any
	_ = json.Unmarshal(rr.Body.Bytes(), &login)
	acc3, _ := login["account"].(map[string]any)
	if acc3 == nil || acc3["authenticated"] != true {
		t.Fatalf("login response: %s", rr.Body.String())
	}

	rr = do(t, h, "POST", "/api/v1/auth/login", map[string]string{"username": testUser, "password": testPass(t, "wrong")}, cookie, csrf2)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("wrong password status = %d", rr.Code)
	}
}

func TestAuthLoginRateLimit(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	rr := do(t, h, "GET", "/api/v1/bootstrap", nil, "", "")
	var boot map[string]any
	_ = json.Unmarshal(rr.Body.Bytes(), &boot)
	cookie := cookieValue(rr)
	csrf, _ := boot["csrfToken"].(string)

	body := map[string]string{"username": "ratelimit", "password": testPass(t, "ratelimit")}
	last := 0
	for i := 0; i < 6; i++ {
		rr = do(t, h, "POST", "/api/v1/auth/login", body, cookie, csrf)
		last = rr.Code
	}
	if last != http.StatusTooManyRequests {
		t.Fatalf("rate limit status = %d, want 429", last)
	}
}

func cookieValue(rr interface{ Result() *http.Response }) string {
	for _, cookie := range rr.Result().Cookies() {
		if cookie.Name == "fz_session" && cookie.Value != "" {
			return cookie.Value
		}
	}
	return ""
}
