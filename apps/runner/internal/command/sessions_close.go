package command

import (
	"context"
	"flag"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsClose() *Command {
	var opts cli.CloseSessionOptions
	return &Command{
		Name:    "close",
		Aliases: []string{"rm"},
		Usage:   "<id> [--no-push] [--force]",
		Summary: "push its branch, end it and remove its worktree",
		Args:    one,
		Flags: func(fs *flag.FlagSet) {
			fs.BoolVar(&opts.NoPush, "no-push", false, "do not push the branch")
			fs.BoolVar(&opts.Force, "force", false, "remove the worktree even with uncommitted changes, or commits that are not on its branch or origin")
		},
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				return app.CloseSession(ctx, env.Out, args[0], opts)
			})
		},
	}
}
