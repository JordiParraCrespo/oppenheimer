package command

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/config"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/server"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/logging"
	"github.com/jordiparracrespo/oppenheimer/packages/go/httpx"
)

// serve is the control-plane-facing HTTP service: the template's REST and
// WebSocket surface, on a TCP port, as the container image runs it. The host
// agent is `run`, which opens no port at all.
func serve() *Command {
	return &Command{
		Name:    "serve",
		Section: sectionService,
		Summary: "the HTTP service on a TCP port (containers)",
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			if err := serveHTTP(ctx, env); err != nil {
				return cli.ExitFailure, err
			}
			return cli.ExitOK, nil
		},
	}
}

func serveHTTP(ctx context.Context, env Env) error {
	cfg, err := config.Load()
	if err != nil {
		return fmt.Errorf("config: %w", err)
	}
	if cfg.Version == "dev" {
		cfg.Version = env.Version
	}
	logger := logging.New(env.Out, logging.Options{
		Level: cfg.LogLevel, Format: cfg.LogFormat, Service: "runner", Version: cfg.Version,
	})
	slog.SetDefault(logger)

	srv, err := server.New(ctx, cfg, logger)
	if err != nil {
		return err
	}
	srv.Start(ctx)
	logger.Info("starting", slog.String("env", string(cfg.Env)), slog.Int("port", cfg.Port))
	return httpx.Serve(ctx, logger, httpx.ServerOptions{
		Addr:              cfg.Addr(),
		ShutdownTimeout:   cfg.ShutdownTimeout,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}, srv.Handler, srv.Shutdown)
}
