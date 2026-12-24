package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func toolsList() *Command {
	return &Command{
		Name:    "ls",
		Aliases: []string{"list"},
		Summary: "git, tmux, gh and the agents: versions, and how to get what is missing",
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error { return app.Tools(ctx, env.Out) })
		},
	}
}
