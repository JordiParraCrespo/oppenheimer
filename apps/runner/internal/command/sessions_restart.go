package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsRestart() *Command {
	return &Command{
		Name:    "restart",
		Usage:   "<id>",
		Summary: "recreate window 0 after a reboot",
		Args:    one,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				return app.RestartSession(ctx, env.Out, args[0])
			})
		},
	}
}
