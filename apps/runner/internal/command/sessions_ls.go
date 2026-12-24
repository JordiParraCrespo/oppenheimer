package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsList() *Command {
	return &Command{
		Name:    "ls",
		Aliases: []string{"list"},
		Summary: "what this host is running",
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error { return app.ListSessions(ctx, env.Out) })
		},
	}
}
