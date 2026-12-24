package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// agentsReady does not build the whole app: a session's window asks it every
// two seconds while it waits for a missing agent.
func agentsReady() *Command {
	return &Command{
		Name:    "ready",
		Usage:   "<command>",
		Summary: "print where an agent CLI is and exit 0 once nothing installs\nor updates it (what a session waiting for it asks)",
		Args:    one,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return cli.AgentReady(ctx, args[0], env.Out)
		},
	}
}
