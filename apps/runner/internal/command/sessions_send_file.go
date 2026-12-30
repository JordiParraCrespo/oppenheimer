package command

import (
	"context"
	"flag"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsSendFile() *Command {
	var caption string
	return &Command{
		Name:    "send-file",
		Section: sectionInside,
		Usage:   `<path> [--caption "line"]`,
		Summary: "show the person a file in its chat",
		Args:    one,
		Flags: func(fs *flag.FlagSet) {
			fs.StringVar(&caption, "caption", "", "a line about the file, shown with it")
		},
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withDelegation(env, func(d cli.Delegation) error { return d.SendFile(ctx, args[0], caption) })
		},
	}
}
