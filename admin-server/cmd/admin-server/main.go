package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"adminserver/internal/api"
	"adminserver/internal/edgeclient"
	"adminserver/internal/store"
)

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	if len(os.Args) > 1 && os.Args[1] == "seed" {
		fs := flag.NewFlagSet("seed", flag.ExitOnError)
		dbPath := fs.String("db", envOr("ADMIN_DB", "data/admin.db"), "Admin SQLite path")
		user := fs.String("user", envOr("ADMIN_BOOTSTRAP_USER", ""), "SuperAdmin username")
		pass := fs.String("pass", envOr("ADMIN_BOOTSTRAP_PASS", ""), "SuperAdmin password")
		name := fs.String("name", "超级管理员", "Display name")
		_ = fs.Parse(os.Args[2:])
		st, err := store.Open(*dbPath)
		if err != nil {
			slog.Error("open admin store", "err", err)
			os.Exit(1)
		}
		defer st.Close()
		if err := st.SeedSuperAdmin(context.Background(), *user, *pass, *name); err != nil {
			slog.Error("seed super admin", "err", err)
			os.Exit(1)
		}
		slog.Info("seeded super admin", "username", *user, "db", *dbPath)
		return
	}

	var (
		addr        = flag.String("addr", envOr("ADMIN_ADDR", "127.0.0.1:8095"), "listen address")
		dbPath      = flag.String("db", envOr("ADMIN_DB", "data/admin.db"), "Admin SQLite path")
		webDir      = flag.String("web", envOr("ADMIN_WEB", "admin-web/dist"), "built admin SPA dir")
		edgeURL     = flag.String("edge-internal", envOr("ADMIN_EDGE_INTERNAL_URL", "http://127.0.0.1:8081"), "edge internal admin URL")
		edgeSecret  = flag.String("edge-secret", envOr("FZ_INTERNAL_SECRET", "fz-internal-dev-secret"), "edge internal secret")
		ipAllowlist = flag.String("ip-allowlist", envOr("ADMIN_IP_ALLOWLIST", ""), "comma-separated CIDR/IP allowlist")
	)
	flag.Parse()

	st, err := store.Open(*dbPath)
	if err != nil {
		slog.Error("open admin store", "err", err)
		os.Exit(1)
	}
	defer st.Close()

	if cnt, err := st.CountAdmins(context.Background()); err == nil && cnt == 0 {
		bUser := strings.TrimSpace(os.Getenv("ADMIN_BOOTSTRAP_USER"))
		bPass := os.Getenv("ADMIN_BOOTSTRAP_PASS")
		if bUser != "" && bPass != "" {
			if err := st.SeedSuperAdmin(context.Background(), bUser, bPass, "超级管理员"); err != nil {
				slog.Error("bootstrap super admin", "err", err)
				os.Exit(1)
			}
			slog.Info("bootstrapped initial super admin", "username", bUser)
		} else {
			slog.Warn("no admin users exist; set ADMIN_BOOTSTRAP_USER/ADMIN_BOOTSTRAP_PASS or run `admin-server seed`")
		}
	}

	edge := edgeclient.New(*edgeURL, *edgeSecret)
	handler := api.New(st, edge, *webDir, *ipAllowlist)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go handler.StartScheduler(ctx)

	srv := &http.Server{
		Addr:              *addr,
		Handler:           handler.Routes(),
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		slog.Info("admin-server listening", "addr", *addr, "allowlist", *ipAllowlist != "")
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("listen", "err", err)
			os.Exit(1)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	slog.Info("shutting down admin-server")
	cancel()
	shCtx, shCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer shCancel()
	_ = srv.Shutdown(shCtx)
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
