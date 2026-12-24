package command

import (
	"context"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsNotify() *Command {
	return &Command{
		Name:    "notify",
		Section: sectionInside,
		Usage:   `"line"`,
		Summary: "tell the person, in the console's Inbox",
		Args:    atLeast(1),
		Parsing: noFlags,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withDelegation(env, func(d cli.Delegation) error { return d.Notify(ctx, strings.Join(args, " ")) })
		},
	}
}
