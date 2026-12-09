package security

import (
	"net"
	"net/http"
	"strings"
)

// IPAllowlistMiddleware parses comma-separated CIDRs or IPs.
// When non-empty, non-matching requests receive 404 to keep the hidden path invisible.
func IPAllowlistMiddleware(rawAllowlist string, next http.Handler) http.Handler {
	rawAllowlist = strings.TrimSpace(rawAllowlist)
	if rawAllowlist == "" {
		return next
	}
	var nets []*net.IPNet
	var ips []net.IP
	for _, part := range strings.Split(rawAllowlist, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if strings.Contains(part, "/") {
			if _, ipNet, err := net.ParseCIDR(part); err == nil {
				nets = append(nets, ipNet)
			}
		} else if ip := net.ParseIP(part); ip != nil {
			ips = append(ips, ip)
		}
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		client := net.ParseIP(ClientIP(r))
		if client == nil {
			http.NotFound(w, r)
			return
		}
		for _, ip := range ips {
			if ip.Equal(client) {
				next.ServeHTTP(w, r)
				return
			}
		}
		for _, n := range nets {
			if n.Contains(client) {
				next.ServeHTTP(w, r)
				return
			}
		}
		http.NotFound(w, r)
	})
}

func SecurityHeadersMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Robots-Tag", "noindex, nofollow")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'")
		next.ServeHTTP(w, r)
	})
}

func ClientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		if idx := strings.IndexByte(xff, ','); idx > 0 {
			xff = xff[:idx]
		}
		return strings.TrimSpace(xff)
	}
	host := r.RemoteAddr
	if idx := strings.LastIndexByte(host, ':'); idx > 0 {
		host = host[:idx]
	}
	return strings.Trim(host, "[]")
}
