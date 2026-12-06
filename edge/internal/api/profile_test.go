package api

import (
	"encoding/json"
	"net/http"
	"testing"
)

func csrfFor(t *testing.T, h *Handler, cookie string) string {
	t.Helper()
	rr := do(t, h, "GET", "/api/v1/bootstrap", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("bootstrap: %d %s", rr.Code, rr.Body.String())
	}
	var boot struct {
		CSRFToken string `json:"csrfToken"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &boot); err != nil {
		t.Fatal(err)
	}
	return boot.CSRFToken
}

func TestUpdateProfileValidatesAvatarAndName(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	_, cookie := registerAccount(t, h, "profile-user")
	csrf := csrfFor(t, h, cookie)

	rr := do(t, h, "PATCH", "/api/v1/account/profile", map[string]any{
		"displayName": "闽江旅人", "avatar": "bee",
	}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("profile update = %d body=%s", rr.Code, rr.Body.String())
	}
	var resp struct {
		DisplayName string `json:"displayName"`
		Avatar      string `json:"avatar"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp.DisplayName != "闽江旅人" || resp.Avatar != "bee" {
		t.Fatalf("profile = %+v", resp)
	}

	// 不允许上传自选头像：只接受默认伙伴 id。
	rr = do(t, h, "PATCH", "/api/v1/account/profile", map[string]any{
		"displayName": "闽江旅人", "avatar": "custom.png",
	}, cookie, csrf)
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("bad avatar = %d body=%s", rr.Code, rr.Body.String())
	}

	// 空昵称拒绝。
	rr = do(t, h, "PATCH", "/api/v1/account/profile", map[string]any{
		"displayName": "   ", "avatar": "bee",
	}, cookie, csrf)
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("blank name = %d body=%s", rr.Code, rr.Body.String())
	}
}
