package command

import (
	"context"
	"flag"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func update() *Command {
	var opts cli.UpdateOptions
	return &Command{
		Name:    "update",
		Section: sectionSetUp,
		Usage:   "[--check|--force|--pin V|--unpin|--rollback]",
		Summary: "check, apply, pin or roll back a version",
		Flags: func(fs *flag.FlagSet) {
			fs.BoolVar(&opts.Check, "check", false, "report what would happen, change nothing")
			fs.BoolVar(&opts.Force, "force", false, "apply now, without waiting for a quiet moment")
			fs.StringVar(&opts.Pin, "pin", "", "freeze this host on a version")
			fs.BoolVar(&opts.Unpin, "unpin", false, "follow the channel again")
			fs.BoolVar(&opts.Rollback, "rollback", false, "return to the previous version")
		},
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				return app.Update(ctx, env.Out, opts)
			})
		},
	}
}
