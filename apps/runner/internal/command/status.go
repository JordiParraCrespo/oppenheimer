package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func status() *Command {
	return &Command{
		Name:    "status",
		Section: sectionSetUp,
		Summary: "platform, pairing, service, tools, disk",
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error { return app.Status(ctx, env.Out) })
		},
	}
}
