package api

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

// newStaticTestHandler builds a Handler backed by a temp dir with the files a
// Vite build would produce, wrapped in the static middleware.
func newStaticTestHandler(t *testing.T) http.Handler {
	t.Helper()
	dir := t.TempDir()
	files := map[string]string{
		"index.html":                         "<html>spa</html>",
		"assets/index-abc12345.js":           "console.log('bundle')",
		"assets/index-abc12345.css":          "body{}",
		"assets/cards/card-n-01.webp":        "webp",
		"assets/cards/card-n-01-thumb.webp":  "thumb",
		"audio/bgm-open.mp3":                 "mp3",
		"fonts/alibaba.woff2":                "woff2",
		"fonts/alibaba-first.b7362468.woff2": "woff2",
		"fonts/fonts.css":                    "css",
	}
	for name, body := range files {
		p := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	h := &Handler{webDir: dir}
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.NotFound(w, r)
	})
	return h.static(next)
}

func TestStaticCacheControlHeaders(t *testing.T) {
	h := newStaticTestHandler(t)
	cases := []struct {
		name   string
		path   string
		status int
		cache  string
	}{
		{"index", "/", http.StatusOK, "no-cache"},
		{"hashed js", "/assets/index-abc12345.js", http.StatusOK, "public, max-age=31536000, immutable"},
		{"hashed css", "/assets/index-abc12345.css", http.StatusOK, "public, max-age=31536000, immutable"},
		{"card image", "/assets/cards/card-n-01.webp", http.StatusOK, "public, max-age=604800"},
		{"thumb", "/assets/cards/card-n-01-thumb.webp", http.StatusOK, "public, max-age=604800"},
		{"audio", "/audio/bgm-open.mp3", http.StatusOK, "public, max-age=604800"},
		{"font", "/fonts/alibaba.woff2", http.StatusOK, "public, max-age=604800"},
		{"hashed font slice", "/fonts/alibaba-first.b7362468.woff2", http.StatusOK, "public, max-age=31536000, immutable"},
		{"fonts css", "/fonts/fonts.css", http.StatusOK, "no-cache"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, tc.path, nil))
			if rec.Code != tc.status {
				t.Fatalf("status = %d, want %d", rec.Code, tc.status)
			}
			if got := rec.Header().Get("Cache-Control"); got != tc.cache {
				t.Fatalf("Cache-Control = %q, want %q", got, tc.cache)
			}
		})
	}
}

func TestStaticMissingAssetIs404(t *testing.T) {
	h := newStaticTestHandler(t)
	for _, path := range []string{"/assets/missing-abc12345.js", "/assets/cards/missing.webp", "/audio/missing.mp3"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusNotFound {
			t.Fatalf("%s status = %d, want 404", path, rec.Code)
		}
	}
}

func TestStaticSpaFallbackOnlyForExtensionlessRoutes(t *testing.T) {
	h := newStaticTestHandler(t)
	for _, path := range []string{"/play/map", "/play/collection", "/settings"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("%s status = %d, want 200", path, rec.Code)
		}
		if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
			t.Fatalf("%s Cache-Control = %q, want no-cache", path, got)
		}
	}
}
