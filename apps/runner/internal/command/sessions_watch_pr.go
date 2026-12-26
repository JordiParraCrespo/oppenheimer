package command

import (
	"context"
	"flag"
	"fmt"
	"strconv"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsWatchPR() *Command {
	var repo string
	var off bool
	return &Command{
		Name:    "watch-pr",
		Section: sectionInside,
		Usage:   "<number> [--repo owner/name] [--off]",
		Summary: "be woken by a pull request's checks, reviews,\ncomments and merge",
		Args:    one,
		Flags: func(fs *flag.FlagSet) {
			fs.StringVar(&repo, "repo", "", "owner/name of the checkout it is in (default: the session's first)")
			fs.BoolVar(&off, "off", false, "stop watching it")
		},
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			number, err := strconv.Atoi(strings.TrimPrefix(args[0], "#"))
			if err != nil || number < 1 {
				return refuse(fmt.Sprintf("%q is not a pull request's number", args[0]))
			}
			return withDelegation(env, func(d cli.Delegation) error { return d.WatchPull(ctx, repo, number, !off) })
		},
	}
}
