package api

import (
	"html/template"
	"net/http"
	"strings"
)

const shareTpl = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{{.Title}} · FZ Poket!</title>
<meta property="og:title" content="{{.Title}}">
<meta property="og:description" content="{{.Desc}}">
<meta property="og:type" content="website">
<meta property="og:image" content="{{.Image}}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="{{.Image}}">
<link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-32.png">
<link rel="apple-touch-icon" sizes="180x180" href="/brand/apple-touch-icon.png">
<link rel="stylesheet" href="/fonts/fonts.css">
<style>body{margin:0;background:#F6F6F7;color:#0A0A0B;font-family:'Noto Sans SC','Microsoft YaHei',sans-serif}
.wrap{max-width:420px;margin:0 auto;padding:48px 24px;text-align:center}
.hand{font-family:'YanShi FoXi Ti','KaiTi',serif;font-size:19px;letter-spacing:.12em;color:#0A0A0B}
h1{font-family:'Alimama ShuHeiTi','Microsoft YaHei',sans-serif;font-size:28px}
p{color:#6B6B70;line-height:1.8}
a{display:inline-block;margin-top:24px;background:#0A0A0B;color:#fff;padding:14px 28px;border-radius:999px;text-decoration:none;font-weight:700}</style>
</head><body><div class="wrap">
<h1>FZ Poket!</h1>
<p class="hand">有福之州，拆开有福卡。</p>
<p>{{.Desc}}</p>
<a href="/play/map">开始探索</a>
</div></body></html>`

// sharePage renders the SSR share page with OG meta for /s/{id}.
func (h *Handler) sharePage(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	title := "FZ Poket! · 走到榕城处，拆开有福卡"
	desc := "到场 · 停留 · 实景扫描，获得专属 3D 卡包。"
	if id != "" {
		pack, err := h.store.GetPack(r.Context(), "", id)
		_ = pack
		_ = err
	}
	tpl, err := template.New("share").Parse(shareTpl)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "template_failed", err.Error())
		return
	}
	scheme := "https"
	if r.TLS == nil && r.Header.Get("X-Forwarded-Proto") != "https" {
		scheme = "http"
	}
	origin := h.publicOrigin
	if origin == "" {
		origin = scheme + "://" + r.Host
	}
	image := origin + "/brand/og-1200x630.png"
	data := map[string]string{"Title": title, "Desc": desc, "Image": image}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	if err := tpl.Execute(w, data); err != nil {
		writeError(w, http.StatusInternalServerError, "template_failed", err.Error())
		return
	}
}
