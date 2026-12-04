package api

import (
	"net/http"
)

// withCSRF enforces double-submit CSRF on state-changing requests:
// the X-CSRF-Token header must match the token derived from the session.
func (h *Handler) withCSRF(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		p, ok := h.playerFromRequest(r)
		if !ok {
			writeError(w, http.StatusUnauthorized, "unauthorized", "会话已过期，请重新进入")
			return
		}
		expected := csrfTokenFor(p.ID)
		got := r.Header.Get("X-CSRF-Token")
		if got == "" || got != expected {
			// 附当前会话的有效 token：客户端据此自愈（token 随会话轮换，
			// localStorage 残留旧玩家 token 时无需刷新页面即可重发）。
			writeJSON(w, http.StatusForbidden, map[string]any{
				"code":      "csrf_failed",
				"message":   "会话校验失败，请刷新页面重试",
				"csrfToken": expected,
			})
			return
		}
		next(w, r)
	}
}
