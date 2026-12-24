package command

import (
	"context"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

func agentsInstall() *Command {
	return &Command{
		Name:  "install",
		Usage: "<name>",
		Summary: "install an agent CLI (" + strings.Join(hostdomain.Installable(hostdomain.InstallAgent), ", ") +
			") as you,\nfrom a checksum-verified release or npm; no sudo",
		Args: one,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				return app.InstallTool(ctx, env.Out, hostdomain.InstallAgent, args[0])
			})
		},
	}
}
