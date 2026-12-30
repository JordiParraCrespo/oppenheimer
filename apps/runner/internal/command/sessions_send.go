package command

import (
	"context"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsSend() *Command {
	return &Command{
		Name:    "send",
		Section: sectionInside,
		Usage:   `<id> "message"`,
		Summary: "type a message into a session's agent (paste, then submit)",
		Args:    atLeast(2),
		Parsing: noFlags,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withDelegation(env, func(d cli.Delegation) error { return d.Send(ctx, args[0], strings.Join(args[1:], " ")) })
		},
	}
}
