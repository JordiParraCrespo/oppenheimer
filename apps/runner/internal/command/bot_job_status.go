package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func botJobStatus() *Command {
	return &Command{
		Name:    "status",
		Usage:   "<id>",
		Summary: "where one job is",
		Args:    one,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withJobs(env, func(j cli.BotJobs) error { return j.Status(ctx, args[0]) })
		},
	}
}
