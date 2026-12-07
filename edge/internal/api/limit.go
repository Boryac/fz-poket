package api

import (
	"net/http"
	"strings"
)

// writeAware routes write methods through the stricter limiter (20/min).
func writeAware(next http.Handler) http.Handler {
	writeLimiter := newRateLimiter(20)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// 菜总出门有自己的存档/社交限流；内部互信接口不面向用户。两者都不走主程序写限流。
		// 剧情进度写入（去抖保存阅读位置、服务端核验的步骤完成、一次性跳过）都是幂等小请求，
		// 快速阅读/连续操作会吃光 20/min 预算，连带把开包与步骤完成打成 429、卡住新手教程，
		// 因此整组豁免；它们仍受 300/min 的总 API 限流保护。
		if isCaizongPath(r.URL.Path) || strings.HasPrefix(r.URL.Path, "/internal/") ||
			strings.HasPrefix(r.URL.Path, "/api/v1/story/") {
			next.ServeHTTP(w, r)
			return
		}
		if r.Method == http.MethodPost || r.Method == http.MethodPut || r.Method == http.MethodPatch || r.Method == http.MethodDelete {
			key := clientIP(r)
			if rateLimitExempt(key) {
				next.ServeHTTP(w, r)
				return
			}
			ok, remaining := writeLimiter.allow(key)
			w.Header().Set("X-RateLimit-Limit", "20")
			w.Header().Set("X-RateLimit-Remaining", itoa(remaining))
			if !ok {
				w.Header().Set("Retry-After", "60")
				writeError(w, http.StatusTooManyRequests, "rate_limited", "请求过于频繁，请稍后再试")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}
