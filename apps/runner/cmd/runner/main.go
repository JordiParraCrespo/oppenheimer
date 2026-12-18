// Command runner is the Oppenheimer host agent and the service template it
// grew from. One binary, one version, one code path per job:
//
//	runner run          the host agent: local socket, self-update, sessions
//	runner register     redeem a registration token from Add host
//	runner install      write and start the launchd agent or systemd user unit
//	runner uninstall    stop the service, revoke the host, erase the identity
//	runner status       what a person needs to answer "is this host working"
//	runner sessions     list, create, attach to and close sessions on this host
//	runner workspaces   where sessions' checkouts live, or move it
//	runner update       check, apply, pin or roll back a version
//	runner agents       install the agent CLIs (claude, codex, …) and keep them current
//	runner tools        the host tools (git, tmux, gh): what is there, install gh
//	runner credential-helper  git's credential helper, over the local socket
//	runner pty          what a session's agent runs under: answers OSC 7501, keeps its reports
//	runner selfcheck    what a staged binary must pass before it is activated
//	runner serve        the control-plane-facing HTTP service (containers)
//	runner version      version, commit, target
//
// Every wiring decision lives in internal/cli (the host agent) or
// internal/server (the service), never here.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/config"
	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/server"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/logging"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
	"github.com/jordiparracrespo/oppenheimer/packages/go/httpx"
)

// Stamped by the build (-ldflags "-X main.version=…").
var (
	version = "dev"
	commit  = ""
)

func main() { os.Exit(run()) }

// run is separate from main so the signal handler is torn down before the
// process exits: os.Exit skips deferred calls.
func run() int {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	code, err := dispatch(ctx, os.Args[1:])
	if err != nil {
		look := cli.LookFor(os.Stderr)
		_, _ = fmt.Fprintln(os.Stderr, look.Label("fail", "error:")+" "+message(err))
	}
	return code
}

func dispatch(ctx context.Context, args []string) (int, error) {
	command := "run"
	if len(args) > 0 {
		command, args = args[0], args[1:]
	}
	switch command {
	case "run":
		return withApp(ctx, runAgent)
	case "register", "pair":
		return register(ctx, args)
	case "identities":
		return withApp(ctx, func(_ context.Context, app *cli.App) error {
			return app.ListIdentities(os.Stdout)
		})
	case "unpair":
		return unpair(ctx, args)
	case "install":
		return install(ctx, args)
	case "uninstall":
		return uninstall(ctx, args)
	case "status":
		return withApp(ctx, func(ctx context.Context, app *cli.App) error {
			return app.Status(ctx, os.Stdout)
		})
	case "sessions", "session":
		return sessions(ctx, args)
	case "bot":
		return bot(ctx, args)
	case "workspaces":
		return workspaces(ctx, args)
	case "update":
		return update(ctx, args)
	case "agents":
		return agents(ctx, args)
	case "tools":
		return tools(ctx, args)
	case "exec":
		return execPolicy(ctx, args)
	case "computer":
		return computerPolicy(ctx, args)
	case "browser":
		return browserPolicy(ctx, args)
	case "remote-control":
		return remoteControlPolicy(ctx, args)
	case "desktop":
		return desktopSharing(ctx, args)
	case "credential-helper":
		// git calls this with the operation as its one argument.
		operation := ""
		if len(args) > 0 {
			operation = args[0]
		}
		return withApp(ctx, func(ctx context.Context, app *cli.App) error {
			return app.CredentialHelper(ctx, operation, os.Stdin, os.Stdout)
		})
	case "pty":
		// A session's window 0 runs its agent under this (statuspty).
		return cli.PTY(ctx, args, os.Stderr)
	case "statusline":
		// Claude Code calls this for a session's status line, the payload on
		// stdin; it never fails the CLI.
		_ = cli.StatusLine(ctx, args, os.Stdin, os.Stdout)
		return cli.ExitOK, nil
	case "selfcheck":
		return withApp(ctx, func(ctx context.Context, app *cli.App) error {
			report, err := app.SelfCheck(ctx)
			if err != nil {
				return err
			}
			_, err = fmt.Fprintln(os.Stdout, string(report))
			return err
		})
	case "serve":
		return serve(ctx)
	case "mcp":
		// An agent in a session starts this as its MCP server: the session
		// commands as tools, on stdin and stdout. The runner names the session
		// and the socket on its command line, since an agent may not pass its
		// environment on to the server.
		fs := flag.NewFlagSet("mcp", flag.ContinueOnError)
		session := fs.String("session", "", "the session the tools act for (default: OPPENHEIMER_SESSION)")
		socket := fs.String("socket", "", "the daemon's socket (default: OPPENHEIMER_SOCKET, else this host's)")
		bot := fs.String("bot", "", "serve Oppenheimer's tools to the running turn of the bot with this home, not the session commands")
		if err := fs.Parse(args); err != nil {
			return cli.ExitUsage, err
		}
		return withDelegation(func(d cli.Delegation) error {
			if *socket != "" {
				d.Socket = *socket
			}
			if *bot != "" {
				return cli.BotMCP(ctx, os.Stdin, os.Stdout, d, *bot, version)
			}
			if *session != "" {
				d.Self = *session
			}
			if *socket != "" {
				d.Socket = *socket
			}
			return cli.MCP(ctx, os.Stdin, os.Stdout, d, version)
		})
	case "skill", "--skill":
		// The manual for an agent in a session: helpers, messages, waits.
		if err := cli.Skill(os.Stdout); err != nil {
			return cli.ExitFailure, err
		}
		return cli.ExitOK, nil
	case "version", "--version", "-v":
		fmt.Printf("oppenheimer-runner %s %s %s/%s\n", version, commit, osName(), archName())
		return cli.ExitOK, nil
	case "help", "-h", "--help":
		usage(os.Stdout)
		return cli.ExitOK, nil
	default:
		usage(os.Stderr)
		return cli.ExitUsage, fmt.Errorf("unknown command %q", command)
	}
}

// withDelegation runs a command that talks to the running daemon over its
// socket rather than building a second copy of the host agent.
func withDelegation(fn func(cli.Delegation) error) (int, error) {
	d, err := cli.NewDelegation(os.Stdout)
	if err != nil {
		return cli.ExitFailure, err
	}
	if err := fn(d); err != nil {
		return cli.ExitCode(err), err
	}
	return cli.ExitOK, nil
}

// withApp builds the host agent and runs one command against it.
func withApp(ctx context.Context, fn func(context.Context, *cli.App) error) (int, error) {
	app, err := cli.New(version)
	if err != nil {
		return cli.ExitFailure, err
	}
	if err := fn(ctx, app); err != nil {
		return cli.ExitCode(err), err
	}
	return cli.ExitOK, nil
}

func runAgent(ctx context.Context, app *cli.App) error {
	logger := logging.New(os.Stdout, logging.Options{
		Level: envOr("RUNNER_LOG_LEVEL", "info"), Format: envOr("RUNNER_LOG_FORMAT", "text"),
		Service: "runner", Version: version,
	})
	slog.SetDefault(logger)
	return app.Run(ctx, logger, cli.RunOptions{
		ErrorTypeBaseURL: envOr("ERROR_TYPE_BASE_URL", problem.DefaultTypeBaseURL),
		ShutdownTimeout:  15 * time.Second,
	})
}

// EnvRegistrationToken is where `register` finds the token when neither
// --token nor --token-file names one. The installer passes it this way so the
// token is never on a command line, where any account on the machine could
// read it in the process list for as long as registration takes.
const EnvRegistrationToken = "OPPENHEIMER_REGISTRATION_TOKEN"

// EnvRegistrationAccount is where `register` finds the account the token
// pairs when --account names none: the installer passes it this way, which a
// runner older than it ignores where it would stop on an unknown flag.
const EnvRegistrationAccount = "OPPENHEIMER_REGISTRATION_ACCOUNT"

func register(ctx context.Context, args []string) (int, error) {
	fs := flag.NewFlagSet("register", flag.ContinueOnError)
	opts := cli.RegisterOptions{}
	var tokenFile string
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
	if err := fs.Parse(args); err != nil {
		return cli.ExitUsage, err
	}
	token, err := registrationToken(opts.Token, tokenFile)
	if err != nil {
		return cli.ExitUsage, err
	}
	opts.Token = token
	if opts.Account == "" {
		opts.Account = strings.TrimSpace(os.Getenv(EnvRegistrationAccount))
	}
	if opts.Token == "" || opts.URL == "" {
		fs.Usage()
		return cli.ExitUsage, errors.New("a token (--token-file, " + EnvRegistrationToken + " or --token) and --url are required")
	}
	return withApp(ctx, func(ctx context.Context, app *cli.App) error {
		return app.Register(ctx, os.Stdout, opts)
	})
}

// registrationToken picks the token from the flag, the file, then the
// environment, in that order. A file is read whole and trimmed; `-` is stdin.
func registrationToken(flagValue, file string) (string, error) {
	if token := strings.TrimSpace(flagValue); token != "" {
		return token, nil
	}
	if file != "" {
		var raw []byte
		var err error
		if file == "-" {
			raw, err = io.ReadAll(io.LimitReader(os.Stdin, 4096))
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

func workspaces(ctx context.Context, args []string) (int, error) {
	fs := flag.NewFlagSet("workspaces", flag.ContinueOnError)
	set := fs.String("set", "", "move where new sessions live (refused while any session still has a checkout)")
	if err := fs.Parse(args); err != nil {
		return cli.ExitUsage, err
	}
	return withApp(ctx, func(ctx context.Context, app *cli.App) error {
		return app.Workspaces(ctx, os.Stdout, *set)
	})
}

func install(ctx context.Context, args []string) (int, error) {
	fs := flag.NewFlagSet("install", flag.ContinueOnError)
	print := fs.Bool("print", false, "print the unit file instead of installing it")
	if err := fs.Parse(args); err != nil {
		return cli.ExitUsage, err
	}
	return withApp(ctx, func(ctx context.Context, app *cli.App) error {
		return app.Install(ctx, os.Stdout, *print)
	})
}

func unpair(ctx context.Context, args []string) (int, error) {
	fs := flag.NewFlagSet("unpair", flag.ContinueOnError)
	opts := cli.UnpairOptions{}
	fs.BoolVar(&opts.Yes, "yes", false, "unpair without asking")
	fs.BoolVar(&opts.Force, "force", false, "end the account's running sessions instead of refusing")
	// The account comes first in the help (`unpair <account> --yes`), and
	// flag stops at the first argument that is not one: parse what follows it
	// too.
	if err := fs.Parse(args); err != nil {
		return cli.ExitUsage, err
	}
	var accounts []string
	for fs.NArg() > 0 {
		accounts = append(accounts, fs.Arg(0))
		if err := fs.Parse(fs.Args()[1:]); err != nil {
			return cli.ExitUsage, err
		}
	}
	if len(accounts) != 1 {
		fs.Usage()
		return cli.ExitUsage, errors.New("name the one account to unpair (`runner identities` lists them)")
	}
	return withApp(ctx, func(ctx context.Context, app *cli.App) error {
		return app.Unpair(ctx, os.Stdin, os.Stdout, accounts[0], opts)
	})
}

func uninstall(ctx context.Context, args []string) (int, error) {
	fs := flag.NewFlagSet("uninstall", flag.ContinueOnError)
	opts := cli.UninstallOptions{}
	fs.BoolVar(&opts.KeepIdentity, "keep-identity", false, "remove the service but keep this host paired")
	fs.BoolVar(&opts.Force, "force", false, "end the runner's running sessions instead of refusing (checkouts stay on disk)")
	if err := fs.Parse(args); err != nil {
		return cli.ExitUsage, err
	}
	return withApp(ctx, func(ctx context.Context, app *cli.App) error {
		return app.Uninstall(ctx, os.Stdout, opts)
	})
}

func update(ctx context.Context, args []string) (int, error) {
	fs := flag.NewFlagSet("update", flag.ContinueOnError)
	opts := cli.UpdateOptions{}
	fs.BoolVar(&opts.Check, "check", false, "report what would happen, change nothing")
	fs.BoolVar(&opts.Force, "force", false, "apply now, without waiting for a quiet moment")
	fs.StringVar(&opts.Pin, "pin", "", "freeze this host on a version")
	fs.BoolVar(&opts.Unpin, "unpin", false, "follow the channel again")
	fs.BoolVar(&opts.Rollback, "rollback", false, "return to the previous version")
	if err := fs.Parse(args); err != nil {
		return cli.ExitUsage, err
	}
	return withApp(ctx, func(ctx context.Context, app *cli.App) error {
		return app.Update(ctx, os.Stdout, opts)
	})
}

// agents dispatches the agent-CLI subcommands: `update`, the round `run`
// does hourly, now, on this host; and `install <name>`, the catalog's
// installer, user-level.
func agents(ctx context.Context, args []string) (int, error) {
	switch {
	case len(args) == 1 && args[0] == "update":
		return withApp(ctx, func(ctx context.Context, app *cli.App) error {
			return app.AgentsUpdate(ctx, os.Stdout)
		})
	case len(args) == 2 && args[0] == "install":
		return withApp(ctx, func(ctx context.Context, app *cli.App) error {
			return app.InstallTool(ctx, os.Stdout, hostdomain.InstallAgent, args[1])
		})
	case len(args) == 2 && args[0] == "ready":
		// A session's window asks this while it waits for a missing agent;
		// light, without the whole app, since it asks every two seconds.
		return cli.AgentReady(ctx, args[1], os.Stdout)
	}
	usage(os.Stderr)
	return cli.ExitUsage, errors.New("usage: runner agents update | runner agents ready <command> | runner agents install <" +
		strings.Join(hostdomain.Installable(hostdomain.InstallAgent), "|") + ">")
}

// tools dispatches the host-tool subcommands: `ls` (the default) prints what
// is there and how to get what is not; `install <name>` installs one the
// runner can (gh), and names the package manager's command for one it cannot.
func tools(ctx context.Context, args []string) (int, error) {
	switch {
	case len(args) == 0 || (len(args) == 1 && (args[0] == "ls" || args[0] == "list")):
		return withApp(ctx, func(ctx context.Context, app *cli.App) error {
			return app.Tools(ctx, os.Stdout)
		})
	case len(args) == 2 && args[0] == "install":
		return withApp(ctx, func(ctx context.Context, app *cli.App) error {
			return app.InstallTool(ctx, os.Stdout, hostdomain.InstallTool, args[1])
		})
	}
	usage(os.Stderr)
	return cli.ExitUsage, errors.New("usage: runner tools [ls] | runner tools install <" +
		strings.Join(hostdomain.Installable(hostdomain.InstallTool), "|") + ">")
}

// browserPolicy dispatches `runner browser`: whether bots may drive a
// browser of their own on this host. Set here and nowhere else.
func browserPolicy(ctx context.Context, args []string) (int, error) {
	switch {
	case len(args) == 0 || (len(args) == 1 && args[0] == "status"):
		return withApp(ctx, func(_ context.Context, app *cli.App) error { return app.BrowserShow(os.Stdout) })
	case len(args) == 1 && (args[0] == "on" || args[0] == "off"):
		return withApp(ctx, func(_ context.Context, app *cli.App) error {
			return app.BrowserSet(os.Stdout, args[0] == "on")
		})
	}
	usage(os.Stderr)
	return cli.ExitUsage, errors.New("usage: runner browser [status] | runner browser on | runner browser off")
}

// remoteControlPolicy dispatches `runner remote-control`: whether Claude
// Code sessions here also open in the Claude app. The switch is the
// account's, in the console; this only shows what the host was last sent.
func remoteControlPolicy(ctx context.Context, args []string) (int, error) {
	switch {
	case len(args) == 0 || (len(args) == 1 && args[0] == "status"):
		return withApp(ctx, func(_ context.Context, app *cli.App) error { return app.RemoteControlShow(os.Stdout) })
	case len(args) == 1 && (args[0] == "on" || args[0] == "off"):
		return cli.ExitUsage, errors.New("remote control is set for your account in the console (Settings, Agents, Show sessions in the Claude app); every host follows it")
	}
	usage(os.Stderr)
	return cli.ExitUsage, errors.New("usage: runner remote-control [status]")
}

// computerPolicy dispatches `runner computer`: whether bots may use this
// host's screen. Like `runner exec`, it is set here and nowhere else.
func computerPolicy(ctx context.Context, args []string) (int, error) {
	switch {
	case len(args) == 0 || (len(args) == 1 && args[0] == "status"):
		return withApp(ctx, func(ctx context.Context, app *cli.App) error { return app.ComputerShow(ctx, os.Stdout) })
	case len(args) == 1 && (args[0] == "on" || args[0] == "off"):
		return withApp(ctx, func(ctx context.Context, app *cli.App) error {
			return app.ComputerSet(ctx, os.Stdout, args[0] == "on")
		})
	}
	usage(os.Stderr)
	return cli.ExitUsage, errors.New("usage: runner computer [status] | runner computer on | runner computer off")
}

// execPolicy dispatches `runner exec`: what this host lets bots run. It is
// set here, on the host, and nowhere else.
func execPolicy(ctx context.Context, args []string) (int, error) {
	switch {
	case len(args) == 0 || (len(args) == 1 && args[0] == "status"):
		return withApp(ctx, func(_ context.Context, app *cli.App) error { return app.ExecShow(os.Stdout) })
	case len(args) == 2 && args[0] == "mode":
		return withApp(ctx, func(_ context.Context, app *cli.App) error { return app.ExecMode(os.Stdout, args[1]) })
	case len(args) >= 2 && args[0] == "allow":
		return withApp(ctx, func(_ context.Context, app *cli.App) error { return app.ExecAllow(os.Stdout, args[1:]) })
	case len(args) >= 2 && args[0] == "deny":
		return withApp(ctx, func(_ context.Context, app *cli.App) error { return app.ExecDeny(os.Stdout, args[1:]) })
	}
	usage(os.Stderr)
	return cli.ExitUsage, errors.New("usage: runner exec [status] | runner exec mode off|allowlist|full | " +
		"runner exec allow <program|/abs/path|/abs/glob/*> [more] | runner exec deny <entry> [more]")
}

// desktopSharing dispatches `runner desktop`: whether the console may watch
// and drive this host's screen, decided here and never over the link.
func desktopSharing(ctx context.Context, args []string) (int, error) {
	switch {
	case len(args) == 0 || (len(args) == 1 && args[0] == "status"):
		return withApp(ctx, func(_ context.Context, app *cli.App) error { return app.DesktopShow(os.Stdout) })
	case args[0] == "on":
		fs := flag.NewFlagSet("desktop on", flag.ContinueOnError)
		opts := cli.DesktopOptions{}
		fs.IntVar(&opts.Port, "port", 0, "the screen-sharing server's loopback port (default 5900)")
		fs.StringVar(&opts.Username, "username", "", "the macOS account Screen Sharing signs in")
		fs.StringVar(&opts.PasswordFile, "password-file", "", "a file, readable by this account only, holding the server's password")
		if err := fs.Parse(args[1:]); err != nil {
			return cli.ExitUsage, err
		}
		return withApp(ctx, func(_ context.Context, app *cli.App) error { return app.DesktopOn(os.Stdout, opts) })
	case len(args) == 1 && args[0] == "off":
		return withApp(ctx, func(_ context.Context, app *cli.App) error { return app.DesktopOff(os.Stdout) })
	}
	usage(os.Stderr)
	return cli.ExitUsage, errors.New("usage: runner desktop [status] | runner desktop on [--port N] [--username U] [--password-file F] | runner desktop off")
}

// sessions dispatches the session subcommands. They are what a person uses on
// the host itself; the console drives the same use cases over the link.
// stringList is a flag given more than once.
type stringList []string

func (l *stringList) String() string     { return strings.Join(*l, ",") }
func (l *stringList) Set(v string) error { *l = append(*l, v); return nil }

// bot is `runner bot …`, which a bot's turn calls as `opp`.
func bot(ctx context.Context, args []string) (int, error) {
	const jobUsage = "usage: opp job start --name N [--publish PATH]... -- CMD [ARGS...] | opp job list | opp job status|logs|cancel <id>"
	if len(args) == 0 || args[0] != "job" {
		return cli.ExitUsage, errors.New(jobUsage)
	}
	args = args[1:]
	if len(args) == 0 {
		return cli.ExitUsage, errors.New(jobUsage)
	}
	sub, args := args[0], args[1:]
	withJobs := func(fn func(cli.BotJobs) error) (int, error) {
		return withDelegation(func(d cli.Delegation) error {
			jobs, err := cli.NewBotJobs(d)
			if err != nil {
				return err
			}
			return fn(jobs)
		})
	}
	switch sub {
	case "start":
		fs := flag.NewFlagSet("opp job start", flag.ContinueOnError)
		name := fs.String("name", "", "a short name for the job: lowercase letters, digits, dots, dashes")
		var publish stringList
		fs.Var(&publish, "publish", "a path under files/ or state/ to move into place from $OPPENHEIMER_JOB_OUT when it succeeds (repeat)")
		if err := fs.Parse(args); err != nil {
			return cli.ExitUsage, err
		}
		command := fs.Args()
		if *name == "" || len(command) == 0 {
			return cli.ExitUsage, errors.New(jobUsage)
		}
		return withJobs(func(j cli.BotJobs) error { return j.Start(ctx, *name, publish, command) })
	case "list", "ls":
		return withJobs(func(j cli.BotJobs) error { return j.List(ctx) })
	case "status", "logs", "cancel":
		if len(args) != 1 {
			return cli.ExitUsage, errors.New(jobUsage)
		}
		id := args[0]
		return withJobs(func(j cli.BotJobs) error {
			switch sub {
			case "status":
				return j.Status(ctx, id)
			case "logs":
				return j.Logs(ctx, id)
			default:
				return j.Cancel(ctx, id)
			}
		})
	}
	return cli.ExitUsage, errors.New(jobUsage)
}

func sessions(ctx context.Context, args []string) (int, error) {
	sub := "ls"
	if len(args) > 0 {
		sub, args = args[0], args[1:]
	}
	switch sub {
	case "ls", "list":
		return withApp(ctx, func(ctx context.Context, app *cli.App) error {
			return app.ListSessions(ctx, os.Stdout)
		})
	case "create", "new":
		fs := flag.NewFlagSet("sessions create", flag.ContinueOnError)
		opts := cli.CreateSessionOptions{}
		fs.StringVar(&opts.Repo, "repo", "", "owner/name (required)")
		fs.StringVar(&opts.Remote, "remote", "", "clone URL, the first time this host sees the repository")
		fs.StringVar(&opts.Base, "base", "main", "branch to cut the session's branch from")
		fs.StringVar(&opts.Branch, "branch", "", "branch name (default: oppenheimer/<session id>)")
		fs.StringVar(&opts.Name, "name", "", "name for the session")
		fs.StringVar(&opts.Agent, "agent", "claude", cli.AgentChoices(false))
		fs.BoolVar(&opts.Existing, "existing", false, "check out --branch instead of creating it")
		fs.StringVar(&opts.Account, "account", "", "the paired account the session is for (default: the first; `runner identities` lists them)")
		if err := fs.Parse(args); err != nil {
			return cli.ExitUsage, err
		}
		if opts.Repo == "" {
			fs.Usage()
			return cli.ExitUsage, errors.New("--repo is required")
		}
		return withApp(ctx, func(ctx context.Context, app *cli.App) error {
			return app.CreateSession(ctx, os.Stdout, opts)
		})
	case "run":
		// From inside a session: start a child session with a task.
		fs := flag.NewFlagSet("sessions run", flag.ContinueOnError)
		opts := cli.ChildOptions{}
		fs.StringVar(&opts.Agent, "agent", cli.DefaultChildAgent, cli.AgentChoices(true))
		fs.StringVar(&opts.Name, "name", "", "name for the child")
		fs.StringVar(&opts.Repo, "repo", "", "owner/name: the child's worktree is of this repository, cut from --base (default: this session's own repository, cut from its HEAD)")
		fs.StringVar(&opts.Base, "base", "", "cut the child's worktree from this branch on origin instead of from this session's HEAD")
		fs.BoolVar(&opts.Here, "here", false, "run the child in this session's own folder, on the same files, instead of a worktree of its own")
		fs.StringVar(&opts.Parent, "parent", "", "the parent session (default: the session this runs in)")
		fs.BoolVar(&opts.OutliveParent, "outlive-parent", false, "keep running when the parent ends")
		fs.BoolVar(&opts.Quiet, "quiet", false, "send the parent no notes when the child is blocked or ends")
		fs.BoolVar(&opts.Keep, "keep", false, "bring the child back on its own after a reboot")
		rest, err := parse(fs, args)
		if err != nil {
			return cli.ExitUsage, err
		}
		if len(rest) == 0 {
			return cli.ExitUsage, errors.New(`usage: runner sessions run [--agent A] [--repo R] "task"`)
		}
		return withDelegation(func(d cli.Delegation) error { return d.Run(ctx, opts, strings.Join(rest, " ")) })
	case "send":
		if len(args) < 2 {
			return cli.ExitUsage, errors.New(`usage: runner sessions send <id> "message"`)
		}
		return withDelegation(func(d cli.Delegation) error { return d.Send(ctx, args[0], strings.Join(args[1:], " ")) })
	case "report":
		if len(args) == 0 {
			return cli.ExitUsage, errors.New(`usage: runner sessions report "message"`)
		}
		return withDelegation(func(d cli.Delegation) error { return d.Report(ctx, strings.Join(args, " ")) })
	case "notify":
		if len(args) == 0 {
			return cli.ExitUsage, errors.New(`usage: runner sessions notify "line"`)
		}
		return withDelegation(func(d cli.Delegation) error { return d.Notify(ctx, strings.Join(args, " ")) })
	case "watch-pr":
		fs := flag.NewFlagSet("sessions watch-pr", flag.ContinueOnError)
		repo := fs.String("repo", "", "owner/name of the checkout it is in (default: the session's first)")
		off := fs.Bool("off", false, "stop watching it")
		rest, err := parse(fs, args)
		if err != nil {
			return cli.ExitUsage, err
		}
		number := 0
		if len(rest) == 1 {
			number, _ = strconv.Atoi(strings.TrimPrefix(rest[0], "#"))
		}
		if number < 1 {
			return cli.ExitUsage, errors.New(`usage: runner sessions watch-pr <number> [--repo owner/name] [--off]`)
		}
		return withDelegation(func(d cli.Delegation) error { return d.WatchPull(ctx, *repo, number, !*off) })
	case "wake-in":
		if len(args) < 2 {
			return cli.ExitUsage, errors.New(`usage: runner sessions wake-in <30m|2h|1d> "what to tell yourself then"`)
		}
		delay, err := cli.ParseWakeDelay(args[0])
		if err != nil {
			return cli.ExitUsage, err
		}
		return withDelegation(func(d cli.Delegation) error { return d.WakeIn(ctx, delay, strings.Join(args[1:], " ")) })
	case "show":
		if len(args) != 1 {
			return cli.ExitUsage, errors.New(`usage: runner sessions show <spec.json | ->`)
		}
		return withDelegation(func(d cli.Delegation) error { return d.ShowVisual(ctx, args[0]) })
	case "send-file":
		fs := flag.NewFlagSet("sessions send-file", flag.ContinueOnError)
		caption := fs.String("caption", "", "a line about the file, shown with it")
		rest, err := parse(fs, args)
		if err != nil {
			return cli.ExitUsage, err
		}
		if len(rest) != 1 {
			return cli.ExitUsage, errors.New(`usage: runner sessions send-file <path> [--caption "line"]`)
		}
		return withDelegation(func(d cli.Delegation) error { return d.SendFile(ctx, rest[0], *caption) })
	case "wait":
		fs := flag.NewFlagSet("sessions wait", flag.ContinueOnError)
		parent := fs.String("parent", "", "the parent session (default: the session this runs in)")
		timeout := fs.Duration("timeout", 30*time.Minute, "how long to wait; the children keep running past it")
		rest, err := parse(fs, args)
		if err != nil {
			return cli.ExitUsage, err
		}
		return withDelegation(func(d cli.Delegation) error { return d.Wait(ctx, *parent, rest, *timeout) })
	case "keep":
		fs := flag.NewFlagSet("sessions keep", flag.ContinueOnError)
		off := fs.Bool("off", false, "stop keeping it: after a reboot it waits for Restart")
		rest, err := parse(fs, args)
		if err != nil {
			return cli.ExitUsage, err
		}
		id := ""
		if len(rest) > 0 {
			id = rest[0]
		}
		return withDelegation(func(d cli.Delegation) error { return d.Keep(ctx, id, !*off) })
	case "children":
		fs := flag.NewFlagSet("sessions children", flag.ContinueOnError)
		parent := fs.String("parent", "", "the parent session (default: the session this runs in)")
		if _, err := parse(fs, args); err != nil {
			return cli.ExitUsage, err
		}
		return withDelegation(func(d cli.Delegation) error { return d.Children(ctx, *parent) })
	case "attach":
		fs := flag.NewFlagSet("sessions attach", flag.ContinueOnError)
		window := fs.Int("window", 0, "window to attach to; 0 is the agent")
		rest, err := parse(fs, args)
		if err != nil {
			return cli.ExitUsage, err
		}
		if len(rest) != 1 {
			return cli.ExitUsage, errors.New("usage: runner sessions attach <id> [--window N]")
		}
		return withApp(ctx, func(_ context.Context, app *cli.App) error {
			return app.AttachSession(rest[0], *window)
		})
	case "window":
		if len(args) != 1 {
			return cli.ExitUsage, errors.New("usage: runner sessions window <id>")
		}
		return withApp(ctx, func(ctx context.Context, app *cli.App) error {
			return app.OpenWindow(ctx, os.Stdout, args[0])
		})
	case "restart":
		if len(args) != 1 {
			return cli.ExitUsage, errors.New("usage: runner sessions restart <id>")
		}
		return withApp(ctx, func(ctx context.Context, app *cli.App) error {
			return app.RestartSession(ctx, os.Stdout, args[0])
		})
	case "close", "rm":
		fs := flag.NewFlagSet("sessions close", flag.ContinueOnError)
		opts := cli.CloseSessionOptions{}
		fs.BoolVar(&opts.NoPush, "no-push", false, "do not push the branch")
		fs.BoolVar(&opts.Force, "force", false, "remove the worktree even with uncommitted changes")
		rest, err := parse(fs, args)
		if err != nil {
			return cli.ExitUsage, err
		}
		if len(rest) != 1 {
			return cli.ExitUsage, errors.New("usage: runner sessions close <id> [--no-push] [--force]")
		}
		return withApp(ctx, func(ctx context.Context, app *cli.App) error {
			return app.CloseSession(ctx, os.Stdout, rest[0], opts)
		})
	default:
		usage(os.Stderr)
		return cli.ExitUsage, fmt.Errorf("unknown sessions command %q", sub)
	}
}

// parse reads flags that may come before or after the positional arguments,
// because `sessions close abc --force` is how a person types it and Go's flag
// package stops at the first non-flag on its own.
func parse(fs *flag.FlagSet, args []string) ([]string, error) {
	var positional []string
	for {
		if err := fs.Parse(args); err != nil {
			return nil, err
		}
		if fs.NArg() == 0 {
			return positional, nil
		}
		positional = append(positional, fs.Arg(0))
		args = fs.Args()[1:]
	}
}

// serve runs the control-plane-facing HTTP service: the template's REST and
// WebSocket surface, on a TCP port, as the container image does. The host
// agent is `run`, which opens no port at all.
func serve(ctx context.Context) (int, error) {
	cfg, err := config.Load()
	if err != nil {
		return cli.ExitFailure, fmt.Errorf("config: %w", err)
	}
	if cfg.Version == "dev" {
		cfg.Version = version
	}
	logger := logging.New(os.Stdout, logging.Options{
		Level: cfg.LogLevel, Format: cfg.LogFormat, Service: "runner", Version: cfg.Version,
	})
	slog.SetDefault(logger)

	srv, err := server.New(ctx, cfg, logger)
	if err != nil {
		return cli.ExitFailure, err
	}
	srv.Start(ctx)
	logger.Info("starting", slog.String("env", string(cfg.Env)), slog.Int("port", cfg.Port))
	err = httpx.Serve(ctx, logger, httpx.ServerOptions{
		Addr:              cfg.Addr(),
		ShutdownTimeout:   cfg.ShutdownTimeout,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}, srv.Handler, srv.Shutdown)
	if err != nil {
		return cli.ExitFailure, err
	}
	return cli.ExitOK, nil
}

// usage is `runner help`: the commands grouped by who runs them and when,
// under the mark. On a terminal the commands are the accent blue; anywhere
// else it is the same text, plain.
func usage(w *os.File) {
	look := cli.LookFor(w)
	look.Banner(w, " "+look.Dim(version), "the host agent: sessions on a machine you own, driven from the console")
	var b strings.Builder
	if !look.Decorated() {
		b.WriteString("oppenheimer-runner — the host agent\n")
	}
	for i, section := range commandSections {
		if i > 0 || !look.Decorated() {
			b.WriteString("\n")
		}
		b.WriteString(look.Bold(section.title) + "\n")
		for _, entry := range section.entries {
			var lines []string
			if entry.what != "" {
				lines = strings.Split(entry.what, "\n")
			}
			if len(lines) > 0 && len(entry.command) <= usageColumn-4 {
				pad := strings.Repeat(" ", usageColumn-2-len([]rune(entry.command)))
				b.WriteString("  " + look.Accent(entry.command) + pad + lines[0] + "\n")
				lines = lines[1:]
			} else {
				b.WriteString("  " + look.Accent(entry.command) + "\n")
			}
			for _, line := range lines {
				b.WriteString(strings.Repeat(" ", usageColumn) + line + "\n")
			}
		}
	}
	b.WriteString("\n" + look.Bold("Exit codes") + "\n")
	b.WriteString("  0 ok, 1 failure, 2 usage, 3 auth, 4 forbidden, 5 not found, 6 unreachable,\n" +
		"  7 incomplete (uninstall erased the identity, but the host is still paired at the control plane)\n")
	_, _ = fmt.Fprint(w, b.String())
}

// usageColumn is where a command's description starts.
const usageColumn = 34

type commandEntry struct{ command, what string }

// commandSections is `runner help`, in the order a person meets the
// commands: pairing the machine, then working on it, then what agents and
// the service call on their own.
var commandSections = []struct {
	title   string
	entries []commandEntry
}{
	{"Set up this machine", []commandEntry{
		{"runner register --url … [--token-file F|-] [--workspaces DIR] [--keep-existing] [--account ID] [--allow-container]",
			"pair this machine with an account, beside any already\npaired; the token can also come from\nOPPENHEIMER_REGISTRATION_TOKEN"},
		{"runner identities", "the accounts this machine is a host in"},
		{"runner unpair <account> [--yes] [--force]",
			"unpair one account: its host, identity and work folder"},
		{"runner install [--print]", "install the launchd agent or systemd user unit"},
		{"runner uninstall [--keep-identity] [--force]",
			"stop the service and unpair this machine; refuses while\nsessions run unless --force, which ends them"},
		{"runner status", "platform, pairing, service, tools, disk"},
		{"runner update [--check|--force|--pin V|--unpin|--rollback]", ""},
		{"runner workspaces [--set DIR]", "where sessions' checkouts live, or move it"},
	}},
	{"Sessions", []commandEntry{
		{"runner sessions ls", "what this host is running"},
		{"runner sessions create --repo owner/name [--remote URL] [--base main] [--agent claude]", ""},
		{"runner sessions attach <id> [--window N]", ""},
		{"runner sessions window <id>", "open another tab in a session"},
		{"runner sessions restart <id>", "recreate window 0 after a reboot"},
		{"runner sessions close <id> [--no-push] [--force]", ""},
		{"runner sessions keep [<id>] [--off]", "bring a session back on its own after a reboot"},
	}},
	{"Agents and tools", []commandEntry{
		{"runner agents update", "bring every installed agent CLI to its latest release\n(run does it on its own unless RUNNER_AGENT_UPDATES=off)"},
		{"runner agents ready <command>", "print where an agent CLI is and exit 0 once nothing installs\nor updates it (what a session waiting for it asks)"},
		{"runner agents install <name>", "install an agent CLI (" + strings.Join(hostdomain.Installable(hostdomain.InstallAgent), ", ") + ") as you,\nfrom a checksum-verified release or npm; no sudo"},
		{"runner tools [ls]", "git, tmux, gh and the agents: versions, and how to get what is missing"},
		{"runner tools install gh", "install GitHub's CLI into ~/.local/bin (git and tmux: the package\nmanager's command is printed, the runner never uses sudo)"},
	}},
	{"What the console may do here", []commandEntry{
		{"runner desktop [status]", "whether the console may watch and drive this screen (off unless you say so)"},
		{"runner desktop on [--port N] [--username U] [--password-file F]", ""},
		{"runner desktop off", "share this host's screen-sharing server (127.0.0.1:5900) with the console, or stop"},
		{"runner exec [status]", "what bots may run on this host (off unless you say so)"},
		{"runner exec mode off|allowlist|full", "off runs nothing, allowlist runs the programs listed, full runs anything"},
		{"runner exec allow <program|/abs/path|/abs/glob/*>...", ""},
		{"runner exec deny <entry>...", "add or remove programs on the allowlist; bots run them with argv\n(no shell) in ~/oppenheimer/bots/<bot> unless they name a folder"},
		{"runner browser [status]", "whether bots may drive a browser of their own on this host (off\nunless you say so), and the browser they would get"},
		{"runner browser on|off", "turn it on or off; each bot gets its own profile, never yours"},
		{"runner remote-control [status]", "whether Claude Code sessions here also open in the Claude app, under the\nclaude.ai account claude is signed in as; set in the console (Settings,\nAgents), sessions take it at their next start or restart"},
		{"runner computer [status]", "whether bots may see this host's screen and use its mouse and\nkeyboard (off unless you say so), and the screen they would use"},
		{"runner computer on|off", "turn it on or off; on a Mac, also allow the runner under Screen\nRecording and Accessibility in System Settings"},
	}},
	{"From inside a session", []commandEntry{
		{"runner sessions run [--agent A] [--repo R] [--outlive-parent] \"task\"", "start a child session with a task"},
		{"runner sessions send <id> \"msg\"", "type a message into a session's agent (paste, then submit)"},
		{"runner sessions wait [<id>...]", "wait for this session's children to finish, block or end"},
		{"runner sessions report \"msg\"", "from inside a child: send the parent a message"},
		{"runner sessions children", "this session's children and what each one says"},
		{"runner sessions send-file <path> [--caption \"line\"]", "show the person a file in its chat"},
		{"runner sessions show <spec.json | ->", "show the person a chart, figures or a table in its chat"},
		{"runner sessions notify \"line\"", "tell the person, in the console's Inbox"},
		{"runner sessions watch-pr <n> [--repo R] [--off]", "be woken by a pull request's checks, reviews,\ncomments and merge"},
		{"runner sessions wake-in <30m|2h|1d> \"note\"", "be woken then with the note, instead of polling"},
		{"runner --skill", "the manual for an agent in a session (helpers, messages, waits)"},
		{"runner mcp", "the same commands as an MCP server on stdio, which each session's agent is given"},
	}},
	{"From inside a bot's turn (as `opp`)", []commandEntry{
		{"runner bot job start --name N [--publish files/…|state/…]... -- CMD [ARGS...]",
			"run CMD in the bot's home past the end of its turn; the bot is\nwoken with the outcome, and a success moves what it named\nfrom $OPPENHEIMER_JOB_OUT into place (at most 4 at once, 24 h each)"},
		{"runner bot job list", "the bot's jobs, newest first"},
		{"runner bot job status|logs|cancel <id>", "one job: where it is, the end of its log, or end it"},
	}},
	{"Run by the service, git and agents", []commandEntry{
		{"runner run", "the host agent (what the service unit starts)"},
		{"runner credential-helper get", "git's credential protocol, answered over the socket"},
		{"runner pty [--report F] -- CMD", "run CMD on a terminal that speaks OSC 7501 (a session's agent runs under it)"},
		{"runner selfcheck", "what a staged binary must pass to be activated"},
		{"runner serve", "the HTTP service on a TCP port (containers)"},
		{"runner version", ""},
	}},
}

func message(err error) string {
	var prob *problem.Error
	if errors.As(err, &prob) {
		text := prob.Title
		if prob.Detail != "" {
			text += ": " + prob.Detail
		}
		// The catalog code is the stable part of the line: what a script, a
		// support thread or an installer can match on when the words change.
		if prob.Code != "" {
			text += " (" + prob.Code + ")"
		}
		return text
	}
	return err.Error()
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
