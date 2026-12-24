package command

import (
	"context"
	"flag"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsKeep() *Command {
	var off bool
	return &Command{
		Name:    "keep",
		Usage:   "[<id>] [--off]",
		Summary: "bring a session back on its own after a reboot",
		Args:    oneOrNone,
		Flags: func(fs *flag.FlagSet) {
			fs.BoolVar(&off, "off", false, "stop keeping it: after a reboot it waits for Restart")
		},
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			id := ""
			if len(args) > 0 {
				id = args[0]
			}
			return withDelegation(env, func(d cli.Delegation) error { return d.Keep(ctx, id, !off) })
		},
	}
}
