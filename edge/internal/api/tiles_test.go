package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestTileProxy(t *testing.T) {
	var gotPath, gotUA string
	calls := 0
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		gotPath = r.URL.Path
		gotUA = r.Header.Get("User-Agent")
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte("PNG"))
	}))
	defer upstream.Close()

	h := &Handler{
		tileUpstream: upstream.URL + "/{z}/{x}/{y}.png",
		tileClient:   upstream.Client(),
		tileCache:    newTileCache(8),
	}
	req := httptest.NewRequest(http.MethodGet, "/tiles/16/53596/26244.png", nil)
	req.SetPathValue("z", "16")
	req.SetPathValue("x", "53596")
	req.SetPathValue("y", "26244.png")
	rr := httptest.NewRecorder()
	h.tile(rr, req)

	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rr.Code, rr.Body.String())
	}
	if gotPath != "/16/53596/26244.png" {
		t.Fatalf("upstream path = %q", gotPath)
	}
	if gotUA == "" {
		t.Fatal("tile proxy must send a User-Agent")
	}
	if rr.Body.String() != "PNG" || rr.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("unexpected tile response: %q %q", rr.Body.String(), rr.Header().Get("Content-Type"))
	}

	// Second request must be served from the in-memory cache.
	rr = httptest.NewRecorder()
	h.tile(rr, req)
	if rr.Code != http.StatusOK || rr.Body.String() != "PNG" {
		t.Fatalf("cached tile response: %d %q", rr.Code, rr.Body.String())
	}
	if calls != 1 {
		t.Fatalf("upstream calls = %d, want 1", calls)
	}
}

func TestTileProxyRejectsOutOfRange(t *testing.T) {
	h := &Handler{}
	req := httptest.NewRequest(http.MethodGet, "/tiles/99/0/0.png", nil)
	req.SetPathValue("z", "99")
	req.SetPathValue("x", "0")
	req.SetPathValue("y", "0.png")
	rr := httptest.NewRecorder()
	h.tile(rr, req)
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("status = %d", rr.Code)
	}
}
