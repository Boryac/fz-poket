package api

import "testing"

func TestResolveTileCRS(t *testing.T) {
	cases := []struct {
		upstream string
		want     string
	}{
		{"https://webrd0{s}.is.autonavi.com/appmaptile?x={x}&y={y}&z={z}", "gcj02"},
		{"https://webst01.is.autonavi.com/appmaptile", "gcj02"},
		{"https://tile.openstreetmap.org/{z}/{x}/{y}.png", "wgs84"},
		{"", "wgs84"},
	}
	for _, c := range cases {
		if got := resolveTileCRS(c.upstream); got != c.want {
			t.Fatalf("resolveTileCRS(%q) = %q, want %q", c.upstream, got, c.want)
		}
	}
}
