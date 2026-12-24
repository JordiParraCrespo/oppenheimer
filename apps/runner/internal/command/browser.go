package command

import (
	"context"
	"io"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// browser is whether bots may drive a browser of their own on this host.
func browser() *Command {
	set := func(on bool) func(context.Context, *cli.App, io.Writer) error {
		return func(_ context.Context, app *cli.App, out io.Writer) error { return app.BrowserSet(out, on) }
	}
	return &Command{
		Name:    "browser",
		Section: sectionConsole,
		Default: "status",
		Subcommands: []*Command{
			hostSwitch("status", "whether bots may drive a browser of their own on this host (off\nunless you say so), and the browser they would get",
				func(_ context.Context, app *cli.App, out io.Writer) error { return app.BrowserShow(out) }),
			hostSwitch("on", "let them; each bot gets its own profile, never yours", set(true)),
			hostSwitch("off", "stop letting them", set(false)),
		},
	}
}
