package command

import (
	"context"
	"flag"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsWait() *Command {
	var parent string
	var timeout time.Duration
	return &Command{
		Name:    "wait",
		Section: sectionInside,
		Usage:   "[<id>...] [--timeout 30m]",
		Summary: "wait for this session's children to finish, block or end",
		Args:    atLeast(0),
		Flags: func(fs *flag.FlagSet) {
			fs.StringVar(&parent, "parent", "", "the parent session (default: the session this runs in)")
			fs.DurationVar(&timeout, "timeout", 30*time.Minute, "how long to wait; the children keep running past it")
		},
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withDelegation(env, func(d cli.Delegation) error { return d.Wait(ctx, parent, args, timeout) })
		},
	}
}
