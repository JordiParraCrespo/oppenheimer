package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func pty() *Command {
	return &Command{
		Name:    "pty",
		Section: sectionService,
		Usage:   "[--report F] -- CMD",
		Summary: "run CMD on a terminal that speaks OSC 7501 (a session's agent runs under it)",
		Args:    atLeast(0),
		Parsing: noFlags,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return cli.PTY(ctx, args, env.Err)
		},
	}
}
