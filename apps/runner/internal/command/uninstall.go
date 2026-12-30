package command

import (
	"context"
	"flag"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func uninstall() *Command {
	var opts cli.UninstallOptions
	return &Command{
		Name:    "uninstall",
		Section: sectionSetUp,
		Usage:   "[--keep-identity] [--force]",
		Summary: "stop the service and unpair this machine; refuses while\nsessions run unless --force, which ends them",
		Flags: func(fs *flag.FlagSet) {
			fs.BoolVar(&opts.KeepIdentity, "keep-identity", false, "remove the service but keep this host paired")
			fs.BoolVar(&opts.Force, "force", false, "end the runner's running sessions instead of refusing (checkouts stay on disk)")
		},
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				return app.Uninstall(ctx, env.Out, opts)
			})
		},
	}
}
