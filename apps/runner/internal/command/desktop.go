package command

import (
	"context"
	"flag"
	"io"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// desktop is whether the console may watch and drive this host's screen,
// decided here and never over the link.
func desktop() *Command {
	var opts cli.DesktopOptions
	on := hostSwitch("on", "share this host's screen-sharing server (127.0.0.1:5900) with the console",
		func(_ context.Context, app *cli.App, out io.Writer) error { return app.DesktopOn(out, opts) })
	on.Usage = "[--port N] [--username U] [--password-file F]"
	on.Flags = func(fs *flag.FlagSet) {
		fs.IntVar(&opts.Port, "port", 0, "the screen-sharing server's loopback port (default 5900)")
		fs.StringVar(&opts.Username, "username", "", "the macOS account Screen Sharing signs in")
		fs.StringVar(&opts.PasswordFile, "password-file", "", "a file, readable by this account only, holding the server's password")
	}
	return &Command{
		Name:    "desktop",
		Section: sectionConsole,
		Default: "status",
		Subcommands: []*Command{
			hostSwitch("status", "whether the console may watch and drive this screen (off unless you say so)",
				func(_ context.Context, app *cli.App, out io.Writer) error { return app.DesktopShow(out) }),
			on,
			hostSwitch("off", "stop sharing it",
				func(_ context.Context, app *cli.App, out io.Writer) error { return app.DesktopOff(out) }),
		},
	}
}
