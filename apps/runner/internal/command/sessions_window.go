package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsWindow() *Command {
	return &Command{
		Name:    "window",
		Usage:   "<id>",
		Summary: "open another tab in a session",
		Args:    one,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				return app.OpenWindow(ctx, env.Out, args[0])
			})
		},
	}
}
