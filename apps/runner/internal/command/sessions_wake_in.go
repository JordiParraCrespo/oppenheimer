package command

import (
	"context"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsWakeIn() *Command {
	return &Command{
		Name:    "wake-in",
		Section: sectionInside,
		Usage:   `<30m|2h|1d> "note"`,
		Summary: "be woken then with the note, instead of polling",
		Args:    atLeast(2),
		Parsing: noFlags,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			delay, err := cli.ParseWakeDelay(args[0])
			if err != nil {
				return cli.ExitUsage, err
			}
			return withDelegation(env, func(d cli.Delegation) error { return d.WakeIn(ctx, delay, strings.Join(args[1:], " ")) })
		},
	}
}
