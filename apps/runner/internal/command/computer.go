package command

import (
	"context"
	"io"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// computer is whether bots may use this host's screen.
func computer() *Command {
	set := func(on bool) func(context.Context, *cli.App, io.Writer) error {
		return func(ctx context.Context, app *cli.App, out io.Writer) error { return app.ComputerSet(ctx, out, on) }
	}
	return &Command{
		Name:    "computer",
		Section: sectionConsole,
		Default: "status",
		Subcommands: []*Command{
			hostSwitch("status", "whether bots may see this host's screen and use its mouse and\nkeyboard (off unless you say so), and the screen they would use",
				func(ctx context.Context, app *cli.App, out io.Writer) error { return app.ComputerShow(ctx, out) }),
			hostSwitch("on", "let them; on a Mac, also allow the runner under Screen\nRecording and Accessibility in System Settings", set(true)),
			hostSwitch("off", "stop letting them", set(false)),
		},
	}
}
