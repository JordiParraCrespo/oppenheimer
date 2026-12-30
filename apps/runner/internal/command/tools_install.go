package command

import (
	"context"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

func toolsInstall() *Command {
	return &Command{
		Name:  "install",
		Usage: "<" + strings.Join(hostdomain.Installable(hostdomain.InstallTool), "|") + ">",
		Summary: "install GitHub's CLI into ~/.local/bin (git and tmux: the package\n" +
			"manager's command is printed, the runner never uses sudo)",
		Args: one,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				return app.InstallTool(ctx, env.Out, hostdomain.InstallTool, args[0])
			})
		},
	}
}
