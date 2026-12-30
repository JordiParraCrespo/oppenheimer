package command

import (
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// bot is what a bot's turn runs as `opp`, a script in its home that calls
// `runner bot`.
func bot() *Command {
	return &Command{
		Name:     "bot",
		CalledAs: "opp",
		Section:  sectionBot,
		Subcommands: []*Command{{
			Name:        "job",
			Subcommands: []*Command{botJobStart(), botJobList(), botJobStatus(), botJobLogs(), botJobCancel()},
		}},
	}
}

func withJobs(env Env, fn func(cli.BotJobs) error) (int, error) {
	return withDelegation(env, func(d cli.Delegation) error {
		jobs, err := cli.NewBotJobs(d)
		if err != nil {
			return err
		}
		return fn(jobs)
	})
}
