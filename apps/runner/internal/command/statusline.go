package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// statusLine never fails the CLI that calls it.
func statusLine() *Command {
	return &Command{
		Name:    "statusline",
		Section: sectionService,
		Usage:   "[--session ID]",
		Summary: "Claude Code's status line in a session, its payload on stdin",
		Args:    atLeast(0),
		Parsing: noFlags,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			_ = cli.StatusLine(ctx, args, env.In, env.Out)
			return cli.ExitOK, nil
		},
	}
}
