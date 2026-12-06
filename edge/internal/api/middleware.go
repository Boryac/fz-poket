package api

import (
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

// rateLimiter is a fixed-window per-key limiter (one window per minute).
type rateLimiter struct {
	mu     sync.Mutex
	window time.Time
	counts map[string]int
	limit  int
}

func newRateLimiter(limit int) *rateLimiter {
	return &rateLimiter{counts: map[string]int{}, limit: limit, window: time.Now()}
}

// allow records a request for key and reports whether it is within the limit.
func (r *rateLimiter) allow(key string) (bool, int) {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now()
	if now.Sub(r.window) >= time.Minute {
		r.window = now
		r.counts = map[string]int{}
	}
	r.counts[key]++
	remaining := r.limit - r.counts[key]
	if remaining < 0 {
		remaining = 0
	}
	return r.counts[key] <= r.limit, remaining
}

// clientIP extracts the rate-limit key: X-Forwarded-For first hop, else RemoteAddr host.
func clientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		if i := strings.IndexByte(xff, ','); i > 0 {
			xff = xff[:i]
		}
		return strings.TrimSpace(xff)
	}
	host := r.RemoteAddr
	if i := strings.LastIndexByte(host, ':'); i > 0 {
		host = host[:i]
	}
	return host
}

// rateLimitExempt reports whether ip is exempt from rate limiting.
// FZ_RATE_WHITELIST is a comma-separated list of exact client IPs (e.g. the
// operator's own address) that skip the general API/write/tile limiters.
func rateLimitExempt(ip string) bool {
	raw := strings.TrimSpace(os.Getenv("FZ_RATE_WHITELIST"))
	if raw == "" {
		return false
	}
	for _, item := range strings.Split(raw, ",") {
		if strings.TrimSpace(item) == ip {
			return true
		}
	}
	return false
}

// rateLimit wraps next with per-IP general limits. Write paths get a stricter limit.
func rateLimit(next http.Handler, limit int) http.Handler {
	limiter := newRateLimiter(limit)
	tileLimiter := newRateLimiter(300)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := clientIP(r)
		if rateLimitExempt(key) {
			next.ServeHTTP(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/tiles/") {
			ok, _ := tileLimiter.allow(key)
			if !ok {
				w.Header().Set("Retry-After", "60")
				writeError(w, http.StatusTooManyRequests, "rate_limited", "请求过于频繁，请稍后再试")
				return
			}
			next.ServeHTTP(w, r)
			return
		}
		// Static SPA assets, fonts and share pages must never exhaust the API
		// budget: a single page load fetches a dozen assets.
		if !strings.HasPrefix(r.URL.Path, "/api/") {
			next.ServeHTTP(w, r)
			return
		}
		ok, remaining := limiter.allow(key)
		w.Header().Set("X-RateLimit-Limit", itoa(limit))
		w.Header().Set("X-RateLimit-Remaining", itoa(remaining))
		if !ok {
			w.Header().Set("Retry-After", "60")
			writeError(w, http.StatusTooManyRequests, "rate_limited", "请求过于频繁，请稍后再试")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var b [12]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		b[i] = '-'
	}
	return string(b[i:])
}
