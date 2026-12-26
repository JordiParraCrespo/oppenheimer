package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func identities() *Command {
	return &Command{
		Name:    "identities",
		Section: sectionSetUp,
		Summary: "the accounts this machine is a host in",
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withApp(ctx, env, func(_ context.Context, app *cli.App) error { return app.ListIdentities(env.Out) })
		},
	}
}
