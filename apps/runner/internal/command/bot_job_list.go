package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func botJobList() *Command {
	return &Command{
		Name:    "list",
		Aliases: []string{"ls"},
		Summary: "the bot's jobs, newest first",
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withJobs(env, func(j cli.BotJobs) error { return j.List(ctx) })
		},
	}
}
