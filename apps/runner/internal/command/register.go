package command

import (
	"context"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// EnvRegistrationToken is where `register` finds the token when neither
// --token nor --token-file names one. The installer passes it this way so the
// token is never on a command line, where any account on the machine could
// read it in the process list for as long as registration takes.
const EnvRegistrationToken = "OPPENHEIMER_REGISTRATION_TOKEN"

// EnvRegistrationAccount is where `register` finds the account the token
// pairs when --account names none: the installer passes it this way, which a
// runner older than it ignores where it would stop on an unknown flag.
const EnvRegistrationAccount = "OPPENHEIMER_REGISTRATION_ACCOUNT"

func register() *Command {
	var opts cli.RegisterOptions
	var tokenFile string
	return &Command{
		Name:    "register",
		Aliases: []string{"pair"},
		Section: sectionSetUp,
		Usage:   "--url … [--token-file F|-] [--workspaces DIR] [--keep-existing] [--account ID] [--allow-container]",
		Summary: "pair this machine with an account, beside any already\npaired; the token can also come from\n" + EnvRegistrationToken,
		Flags: func(fs *flag.FlagSet) {
			fs.StringVar(&opts.Token, "token", "", "registration token from Add host (prefer --token-file or "+EnvRegistrationToken+")")
			fs.StringVar(&tokenFile, "token-file", "", "read the registration token from this file, or from stdin with -")
			fs.StringVar(&opts.URL, "url", "", "control plane URL (required)")
			fs.StringVar(&opts.Name, "name", "", "name for this host (default: its hostname)")
			fs.StringVar(&opts.Channel, "channel", "", "release channel: stable or beta")
			fs.StringVar(&opts.Workspaces, "workspaces", "", "the work folder, where stores and sessions' checkouts live (default: ~/oppenheimer)")
			fs.BoolVar(&opts.Force, "force", false, "re-pair this machine for an account that already paired it")
			fs.BoolVar(&opts.KeepExisting, "keep-existing", false, "if this account already paired this machine with this control plane, keep that")
			fs.StringVar(&opts.Account, "account", "", "the account the token belongs to, so a machine it already paired keeps its pairing without spending the token")
			fs.BoolVar(&opts.AllowContainer, "allow-container", false, "pair a machine that looks like a container or CI job anyway")
		},
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			token, err := registrationToken(env.In, opts.Token, tokenFile)
			if err != nil {
				return cli.ExitUsage, err
			}
			opts.Token = token
			if opts.Account == "" {
				opts.Account = strings.TrimSpace(os.Getenv(EnvRegistrationAccount))
			}
			if opts.Token == "" || opts.URL == "" {
				return refuse("a token (--token-file, " + EnvRegistrationToken + " or --token) and --url are required")
			}
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				return app.Register(ctx, env.Out, opts)
			})
		},
	}
}

// registrationToken picks the token from the flag, the file, then the
// environment, in that order. A file is read whole and trimmed; `-` is stdin.
func registrationToken(stdin io.Reader, flagValue, file string) (string, error) {
	if token := strings.TrimSpace(flagValue); token != "" {
		return token, nil
	}
	if file != "" {
		var raw []byte
		var err error
		if file == "-" {
			raw, err = io.ReadAll(io.LimitReader(stdin, 4096))
		} else {
			raw, err = os.ReadFile(file) //nolint:gosec // the user names the file on purpose
		}
		if err != nil {
			return "", fmt.Errorf("read the token: %w", err)
		}
		return strings.TrimSpace(string(raw)), nil
	}
	return strings.TrimSpace(os.Getenv(EnvRegistrationToken)), nil
}
