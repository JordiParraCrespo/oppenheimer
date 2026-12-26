package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func botJobLogs() *Command {
	return &Command{
		Name:    "logs",
		Usage:   "<id>",
		Summary: "the end of its log",
		Args:    one,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withJobs(env, func(j cli.BotJobs) error { return j.Logs(ctx, args[0]) })
		},
	}
}
