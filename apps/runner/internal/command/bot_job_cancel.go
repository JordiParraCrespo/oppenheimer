package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func botJobCancel() *Command {
	return &Command{
		Name:    "cancel",
		Usage:   "<id>",
		Summary: "end it",
		Args:    one,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withJobs(env, func(j cli.BotJobs) error { return j.Cancel(ctx, args[0]) })
		},
	}
}
