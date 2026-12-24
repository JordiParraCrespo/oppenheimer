package command

import (
	"context"
	"flag"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsChildren() *Command {
	var parent string
	return &Command{
		Name:    "children",
		Section: sectionInside,
		Summary: "this session's children and what each one says",
		Flags: func(fs *flag.FlagSet) {
			fs.StringVar(&parent, "parent", "", "the parent session (default: the session this runs in)")
		},
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withDelegation(env, func(d cli.Delegation) error { return d.Children(ctx, parent) })
		},
	}
}
