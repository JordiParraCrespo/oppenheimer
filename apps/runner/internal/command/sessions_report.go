package command

import (
	"context"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsReport() *Command {
	return &Command{
		Name:    "report",
		Section: sectionInside,
		Usage:   `"message"`,
		Summary: "from inside a child: send the parent a message",
		Args:    atLeast(1),
		Parsing: noFlags,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withDelegation(env, func(d cli.Delegation) error { return d.Report(ctx, strings.Join(args, " ")) })
		},
	}
}
