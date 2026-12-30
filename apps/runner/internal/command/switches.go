package command

import (
	"context"
	"io"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// hostSwitch is one word (`status`, `on`, `off`) of a host's switch: what the
// console or bots may do on this machine, which the person on it decides.
func hostSwitch(name, summary string, do func(context.Context, *cli.App, io.Writer) error) *Command {
	return &Command{
		Name:    name,
		Summary: summary,
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error { return do(ctx, app, env.Out) })
		},
	}
}
