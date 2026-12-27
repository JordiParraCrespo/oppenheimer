package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func agentsUpdate() *Command {
	return &Command{
		Name:    "update",
		Summary: "bring every installed agent CLI to its latest release\n(run does it on its own unless RUNNER_AGENT_UPDATES=off)",
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error { return app.AgentsUpdate(ctx, env.Out) })
		},
	}
}
