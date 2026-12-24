package command

import (
	"context"
	"flag"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func unpair() *Command {
	var opts cli.UnpairOptions
	return &Command{
		Name:    "unpair",
		Section: sectionSetUp,
		Usage:   "<account> [--yes] [--force]",
		Summary: "unpair one account: its host, identity and work folder\n(`runner identities` lists the accounts)",
		Args:    one,
		Flags: func(fs *flag.FlagSet) {
			fs.BoolVar(&opts.Yes, "yes", false, "unpair without asking")
			fs.BoolVar(&opts.Force, "force", false, "end the account's running sessions instead of refusing")
		},
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				return app.Unpair(ctx, env.In, env.Out, args[0], opts)
			})
		},
	}
}
