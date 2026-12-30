package command

import (
	"context"
	"flag"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func install() *Command {
	var printOnly bool
	return &Command{
		Name:    "install",
		Section: sectionSetUp,
		Usage:   "[--print]",
		Summary: "install the launchd agent or systemd user unit",
		Flags: func(fs *flag.FlagSet) {
			fs.BoolVar(&printOnly, "print", false, "print the unit file instead of installing it")
		},
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				return app.Install(ctx, env.Out, printOnly)
			})
		},
	}
}
