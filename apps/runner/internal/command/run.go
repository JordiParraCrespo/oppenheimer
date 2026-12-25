package command

import (
	"context"
	"log/slog"
	"os"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/daemon"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/logging"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

func run() *Command {
	return &Command{
		Name:    "run",
		Section: sectionService,
		Summary: "the host agent (what the service unit starts)",
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				logger := logging.New(env.Out, logging.Options{
					Level: envOr("RUNNER_LOG_LEVEL", "info"), Format: envOr("RUNNER_LOG_FORMAT", "text"),
					Service: "runner", Version: env.Version,
				})
				slog.SetDefault(logger)
				return app.Run(ctx, logger, daemon.RunOptions{
					ErrorTypeBaseURL: envOr("ERROR_TYPE_BASE_URL", problem.DefaultTypeBaseURL),
					ShutdownTimeout:  15 * time.Second,
				})
			})
		},
	}
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
