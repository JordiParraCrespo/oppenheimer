package command

import (
	"context"
	"errors"
	"io"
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
			// Reading this host's state can hang too, on a disk that does not
			// answer; past here the daemon watches over itself.
			wiring := time.AfterFunc(wiringLimit, func() {
				panic("the runner was stuck and ended itself to be started again: it could not read this host's state")
			})
			defer wiring.Stop()
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				wiring.Stop()
				out, rotated := serviceLogs(env, app)
				logger := logging.New(out, logging.Options{
					Level: envOr("RUNNER_LOG_LEVEL", "info"), Format: envOr("RUNNER_LOG_FORMAT", "text"),
					Service: "runner", Version: env.Version,
				})
				slog.SetDefault(logger)
				if rotated != nil {
					logger.Warn("the service's logs could not be rotated", slog.Any("error", rotated))
				}
				return app.Run(ctx, logger, daemon.RunOptions{
					ErrorTypeBaseURL: envOr("ERROR_TYPE_BASE_URL", problem.DefaultTypeBaseURL),
					ShutdownTimeout:  15 * time.Second,
				})
			})
		},
	}
}

// wiringLimit is many times what reading the state takes on a slow disk.
const wiringLimit = 5 * time.Minute

// logRotation bounds each of the service's two logs to three files of 10 MB:
// neither launchd nor systemd rotates a file it was told to append to.
var logRotation = logging.Rotation{MaxBytes: 10 << 20, Keep: 3}

// serviceLogs is standard output as the runner's log, rotated when it is the
// file the service unit names. Standard error, which only a crash writes to,
// is looked at here, once.
func serviceLogs(env Env, app *cli.App) (out io.Writer, err error) {
	unit, _ := app.Service.Unit()
	if stream, ok := env.Err.(*os.File); ok {
		_, err = logging.Rotating(stream, unit.StderrPath(), logRotation)
	}
	stream, ok := env.Out.(*os.File)
	if !ok {
		return env.Out, err
	}
	out, outErr := logging.Rotating(stream, unit.StdoutPath(), logRotation)
	return out, errors.Join(err, outErr)
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
