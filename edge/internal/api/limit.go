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
		if isCaizongPath(r.URL.Path) || strings.HasPrefix(r.URL.Path, "/internal/") {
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
