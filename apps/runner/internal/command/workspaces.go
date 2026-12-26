package command

import (
	"context"
	"flag"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func workspaces() *Command {
	var set string
	return &Command{
		Name:    "workspaces",
		Section: sectionSetUp,
		Usage:   "[--set DIR]",
		Summary: "where sessions' checkouts live, or move it",
		Flags: func(fs *flag.FlagSet) {
			fs.StringVar(&set, "set", "", "move where new sessions live (refused while any session still has a checkout)")
		},
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				return app.Workspaces(ctx, env.Out, set)
			})
		},
	}
}
