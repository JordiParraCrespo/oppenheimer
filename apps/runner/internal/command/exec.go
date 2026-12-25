package command

import (
	"context"
	"io"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// exec is what this host lets bots run.
func exec() *Command {
	return &Command{
		Name:    "exec",
		Section: sectionConsole,
		Default: "status",
		Subcommands: []*Command{
			hostSwitch("status", "what bots may run on this host (off unless you say so)",
				func(_ context.Context, app *cli.App, out io.Writer) error { return app.ExecShow(out) }),
			{
				Name:    "mode",
				Usage:   "off|allowlist|full",
				Summary: "off runs nothing, allowlist runs the programs listed, full runs anything",
				Args:    one,
				Run: func(ctx context.Context, env Env, args []string) (int, error) {
					return withApp(ctx, env, func(_ context.Context, app *cli.App) error { return app.ExecMode(env.Out, args[0]) })
				},
			},
			{
				Name:  "allow",
				Usage: "<program|/abs/path|/abs/glob/*>...",
				Summary: "add programs to the allowlist; bots run them with argv (no shell)\n" +
					"in ~/oppenheimer/bots/<bot> unless they name a folder",
				Args: atLeast(1),
				Run: func(ctx context.Context, env Env, args []string) (int, error) {
					return withApp(ctx, env, func(_ context.Context, app *cli.App) error { return app.ExecAllow(env.Out, args) })
				},
			},
			{
				Name:    "deny",
				Usage:   "<entry>...",
				Summary: "take programs off the allowlist",
				Args:    atLeast(1),
				Run: func(ctx context.Context, env Env, args []string) (int, error) {
					return withApp(ctx, env, func(_ context.Context, app *cli.App) error { return app.ExecDeny(env.Out, args) })
				},
			},
		},
	}
}
