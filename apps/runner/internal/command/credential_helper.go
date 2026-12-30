package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// credentialHelper is called by git with the operation as its one argument.
func credentialHelper() *Command {
	return &Command{
		Name:    "credential-helper",
		Section: sectionService,
		Usage:   "get",
		Summary: "git's credential protocol, answered over the socket",
		Args:    oneOrNone,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			operation := ""
			if len(args) > 0 {
				operation = args[0]
			}
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				return app.CredentialHelper(ctx, operation, env.In, env.Out)
			})
		},
	}
}
