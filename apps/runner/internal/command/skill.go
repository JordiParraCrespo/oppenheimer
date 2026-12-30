package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func skill() *Command {
	return &Command{
		Name:    "skill",
		Aliases: []string{"--skill"},
		Section: sectionInside,
		Summary: "the manual for an agent in a session (helpers, messages, waits)",
		Run: func(_ context.Context, env Env, _ []string) (int, error) {
			return outcome(cli.Skill(env.Out))
		},
	}
}
