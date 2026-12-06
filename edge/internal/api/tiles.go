package api

import (
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const defaultTileUpstream = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"

// resolveTileCRS decides which datum the proxied raster tiles use. AMap /
// Gaode tiles are GCJ-02; OSM and most mirrors are WGS-84. FZ_TILE_CRS wins
// when set so operators can override a provider that changes its tiles.
func resolveTileCRS(upstream string) string {
	switch strings.ToLower(strings.TrimSpace(os.Getenv("FZ_TILE_CRS"))) {
	case "gcj02":
		return "gcj02"
	case "wgs84":
		return "wgs84"
	}
	u := strings.ToLower(upstream)
	if strings.Contains(u, "autonavi") || strings.Contains(u, "amap") || strings.Contains(u, "gaode") {
		return "gcj02"
	}
	return "wgs84"
}

func tileAttributionFor(crs string) string {
	if crs == "gcj02" {
		return "高德地图"
	}
	return "OpenStreetMap contributors"
}

// publicConfig exposes non-secret runtime hints the SPA needs. The map must
// know the tile datum before it projects POIs/user position.
func (h *Handler) publicConfig(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"tileCrs":         h.tileCRS,
		"tileAttribution": h.tileAttribution,
	})
}

const tileCacheTTL = 24 * time.Hour

type tileCacheEntry struct {
	body        []byte
	contentType string
	expires     time.Time
}

// tileCache keeps recently proxied tiles in memory so a burst of clients does
// not hammer the upstream provider (which rate-limits by egress IP).
type tileCache struct {
	mu      sync.Mutex
	entries map[string]tileCacheEntry
	order   []string
	max     int
}

func newTileCache(max int) *tileCache {
	return &tileCache{entries: make(map[string]tileCacheEntry, max), max: max}
}

func (c *tileCache) get(key string) (tileCacheEntry, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.entries[key]
	if !ok {
		return tileCacheEntry{}, false
	}
	if time.Now().After(entry.expires) {
		delete(c.entries, key)
		return tileCacheEntry{}, false
	}
	return entry, true
}

func (c *tileCache) put(key string, entry tileCacheEntry) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if _, exists := c.entries[key]; !exists {
		if len(c.order) >= c.max {
			oldest := c.order[0]
			c.order = c.order[1:]
			delete(c.entries, oldest)
		}
		c.order = append(c.order, key)
	}
	c.entries[key] = entry
}

// tile proxies map tiles through the edge server so phones on the LAN do not
// need direct access to the tile provider (common when the mobile network
// cannot reach openstreetmap.org, or the Wi-Fi has no internet route).
func (h *Handler) tile(w http.ResponseWriter, r *http.Request) {
	z, err := strconv.Atoi(r.PathValue("z"))
	if err != nil || z < 0 || z > 19 {
		writeError(w, http.StatusBadRequest, "bad_tile", "invalid tile zoom")
		return
	}
	x, err := strconv.Atoi(r.PathValue("x"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_tile", "invalid tile x")
		return
	}
	y, err := strconv.Atoi(strings.TrimSuffix(r.PathValue("y"), ".png"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_tile", "invalid tile y")
		return
	}
	span := 1 << z
	if x < 0 || x >= span || y < 0 || y >= span {
		writeError(w, http.StatusBadRequest, "bad_tile", "tile out of range")
		return
	}

	target := strings.NewReplacer(
		"{z}", strconv.Itoa(z),
		"{x}", strconv.Itoa(x),
		"{y}", strconv.Itoa(y),
	).Replace(h.tileUpstream)

	if cached, ok := h.tileCache.get(target); ok {
		w.Header().Set("Content-Type", cached.contentType)
		w.Header().Set("Cache-Control", "public, max-age=86400")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(cached.body)
		return
	}

	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, target, nil)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "tile_request", "cannot build tile request")
		return
	}
	req.Header.Set("User-Agent", "FZPoket/1.0 (tile proxy; local deployment)")
	req.Header.Set("Accept", "image/png,image/*")

	resp, err := h.tileClient.Do(req)
	if err != nil {
		writeError(w, http.StatusBadGateway, "tile_unreachable", "tile provider unreachable")
		return
	}
	defer resp.Body.Close()

	contentType := resp.Header.Get("Content-Type")
	if contentType == "" {
		contentType = "image/png"
	}
	w.Header().Set("Content-Type", contentType)
	if resp.StatusCode == http.StatusOK {
		// 仅成功响应可缓存；上游 404/5xx 等错误若也带长缓存头，客户端会把错误瓦片
		// 缓存一天，地图出现长时间空白，重试要等缓存过期。
		w.Header().Set("Cache-Control", "public, max-age=86400")
		body, readErr := io.ReadAll(resp.Body)
		if readErr != nil {
			writeError(w, http.StatusBadGateway, "tile_read", "tile upstream read failed")
			return
		}
		h.tileCache.put(target, tileCacheEntry{
			body:        body,
			contentType: contentType,
			expires:     time.Now().Add(tileCacheTTL),
		})
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(body)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}
