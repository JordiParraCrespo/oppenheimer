package command

import (
	"context"
	"errors"
	"io"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// remoteControl is whether Claude Code sessions here also open in the Claude
// app. The switch is the account's, in the console: the host only shows what
// it was last sent, and `on` and `off` say where to turn it.
func remoteControl() *Command {
	return &Command{
		Name:    "remote-control",
		Section: sectionConsole,
		Default: "status",
		Subcommands: []*Command{
			hostSwitch("status", "whether Claude Code sessions here also open in the Claude app, under the\n"+
				"claude.ai account claude is signed in as; set in the console (Settings,\n"+
				"Agents), sessions take it at their next start or restart",
				func(_ context.Context, app *cli.App, out io.Writer) error { return app.RemoteControlShow(out) }),
			{
				Name:    "on",
				Aliases: []string{"off"},
				Summary: "set for your account in the console, not here",
				Hidden:  true,
				Run: func(context.Context, Env, []string) (int, error) {
					return cli.ExitUsage, errors.New("remote control is set for your account in the console (Settings, Agents, Show sessions in the Claude app); every host follows it")
				},
			},
		},
	}
}
