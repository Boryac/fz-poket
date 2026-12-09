package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"fzd/internal/api"
	"fzd/internal/store"
)

func main() {
	var (
		addr         = flag.String("addr", envOr("FZ_ADDR", "127.0.0.1:8080"), "listen address")
		internalAddr = flag.String("internal-addr", envOr("FZ_INTERNAL_ADDR", "127.0.0.1:8081"), "private internal admin listen address")
		dbPath       = flag.String("db", envOr("FZ_DB", "data/fz.db"), "SQLite database path")
		webDir       = flag.String("web", envOr("FZ_WEB", "web/dist"), "built SPA directory")
		engineURL    = flag.String("engine", envOr("FZ_ENGINE", "http://127.0.0.1:8090"), "Rust engine URL")
		publicOrigin = flag.String("public-origin", envOr("FZ_PUBLIC_ORIGIN", ""), "public origin for share links (optional)")
		tlsCert      = flag.String("tls-cert", envOr("FZ_TLS_CERT", ""), "TLS certificate path (optional, enables HTTPS)")
		tlsKey       = flag.String("tls-key", envOr("FZ_TLS_KEY", ""), "TLS private key path (optional, enables HTTPS)")
	)
	flag.Parse()

	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	st, err := store.Open(*dbPath)
	if err != nil {
		slog.Error("open store", "err", err)
		os.Exit(1)
	}
	defer st.Close()

	handler, err := api.New(st, *webDir, *engineURL, *publicOrigin)
	if err != nil {
		slog.Error("build handler", "err", err)
		os.Exit(1)
	}

	srv := &http.Server{
		Addr:              *addr,
		Handler:           handler.Routes(),
		ReadHeaderTimeout: 5 * time.Second,
	}

	internalSrv := &http.Server{
		Addr:              *internalAddr,
		Handler:           handler.InternalAdminRoutes(api.InternalSecret()),
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		slog.Info("internal admin listening", "addr", *internalAddr)
		if err := internalSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("internal listen", "err", err)
		}
	}()

	go func() {
		slog.Info("listening", "addr", *addr, "tls", *tlsCert != "" && *tlsKey != "")
		var err error
		if *tlsCert != "" && *tlsKey != "" {
			err = srv.ListenAndServeTLS(*tlsCert, *tlsKey)
		} else {
			err = srv.ListenAndServe()
		}
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("listen", "err", err)
			os.Exit(1)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	slog.Info("shutting down")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = internalSrv.Shutdown(ctx)
	_ = srv.Shutdown(ctx)
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
