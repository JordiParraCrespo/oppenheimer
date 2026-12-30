package command

import (
	"context"
	"flag"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsAttach() *Command {
	var window int
	return &Command{
		Name:    "attach",
		Usage:   "<id> [--window N]",
		Summary: "open a session's terminal here",
		Args:    one,
		Flags: func(fs *flag.FlagSet) {
			fs.IntVar(&window, "window", 0, "window to attach to; 0 is the agent")
		},
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withApp(ctx, env, func(_ context.Context, app *cli.App) error {
				return app.AttachSession(args[0], window)
			})
		},
	}
}
