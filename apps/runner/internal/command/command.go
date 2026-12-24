// Package command is the runner's command line: a tree of commands, one file
// each, holding the command's flags, its help and what it runs. The parser,
// `runner help` and every `--help` read the same tree, so a command cannot be
// documented one way and parsed another.
//
// It wires nothing: a command hands its flags to internal/cli (the host
// agent) or internal/server (the HTTP service).
package command

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"slices"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// Env is what the process gives a command: how the binary was stamped, and
// its streams.
type Env struct {
	Version string
	Commit  string
	In      io.Reader
	Out     io.Writer
	Err     io.Writer
}

// Command is one word of the command line: a group with Subcommands, or a
// leaf with Run.
type Command struct {
	Name    string
	Aliases []string
	// CalledAs replaces the whole command line up to here in help and errors,
	// for a group people reach through a script of another name.
	CalledAs string
	// Section is the heading it is listed under in `runner help`; a
	// subcommand without one takes its group's.
	Section string
	// Usage is what follows the name: the arguments and the flags worth
	// naming on one line. `--help` lists every flag.
	Usage string
	// Summary is what it does, in lines short enough for `runner help`.
	Summary string
	// Hidden keeps it out of `runner help`.
	Hidden bool

	Subcommands []*Command
	// Default is the subcommand a group runs when none is named.
	Default string

	Flags   func(*flag.FlagSet)
	Args    arity
	Parsing parsing
	// Run returns the exit code, which a wrapped program decides without
	// there being an error.
	Run func(ctx context.Context, env Env, args []string) (int, error)
}

// parsing is where a command's flags may stand.
type parsing int

const (
	// flagsAnywhere takes flags before and after the arguments: `sessions
	// close abc --force` is how a person types it, and Go's flag package
	// stops at the first argument on its own.
	flagsAnywhere parsing = iota
	// flagsFirst leaves everything from the first argument on alone, for a
	// command that takes another program's command line.
	flagsFirst
	// noFlags passes the arguments as they are, for free text, which may
	// start with a dash, and for commands that read their own.
	noFlags
)

// arity is how many arguments a command takes; the zero value is none.
type arity struct {
	min, max  int
	unbounded bool
}

var (
	one       = arity{min: 1, max: 1}
	oneOrNone = arity{max: 1}
)

func atLeast(n int) arity { return arity{min: n, unbounded: true} }

// Main runs the command args name and returns the process's exit code,
// having said on env.Err what went wrong.
func Main(ctx context.Context, args []string, env Env) int {
	code, err := invocation{root(), "runner"}.dispatch(ctx, env, args)
	if err != nil {
		look := cli.LookFor(env.Err)
		_, _ = fmt.Fprintln(env.Err, look.Label("fail", "error:")+" "+message(err))
	}
	return code
}

// invocation is a command and the words that reached it.
type invocation struct {
	*Command
	path string
}

func (i invocation) sub(c *Command) invocation {
	if c.CalledAs != "" {
		return invocation{c, c.CalledAs}
	}
	return invocation{c, i.path + " " + c.Name}
}

func (i invocation) synopsis() string {
	if len(i.Subcommands) > 0 {
		if i.Default != "" {
			return i.path + " [command]"
		}
		return i.path + " <command>"
	}
	return strings.TrimSpace(i.path + " " + i.Usage)
}

func (i invocation) dispatch(ctx context.Context, env Env, args []string) (int, error) {
	if len(i.Subcommands) == 0 {
		return i.run(ctx, env, args)
	}
	if len(args) == 0 {
		if i.Default == "" {
			return i.refuse("a command is missing: " + strings.Join(i.names(), ", "))
		}
		args = []string{i.Default}
	}
	if args[0] == "help" || isHelpFlag(args[0]) {
		return i.help(env, args[1:])
	}
	next, ok := i.find(args[0])
	if !ok {
		return i.refuse(fmt.Sprintf("unknown command %q", args[0]))
	}
	return next.dispatch(ctx, env, args[1:])
}

// help answers `runner help [command…]`.
func (i invocation) help(env Env, words []string) (int, error) {
	for _, word := range words {
		next, ok := i.find(word)
		if !ok {
			return i.refuse(fmt.Sprintf("unknown command %q", word))
		}
		i = next
	}
	i.printHelp(env)
	return cli.ExitOK, nil
}

func (i invocation) run(ctx context.Context, env Env, args []string) (int, error) {
	args, err := i.parse(i.flagSet(), args)
	if errors.Is(err, flag.ErrHelp) {
		return i.help(env, nil)
	}
	if err != nil {
		return i.refuse(err.Error())
	}
	if len(args) < i.Args.min {
		return i.refuse("an argument is missing")
	}
	if !i.Args.unbounded && len(args) > i.Args.max {
		return i.refuse(fmt.Sprintf("unexpected argument %q", args[i.Args.max]))
	}
	code, err := i.Run(ctx, env, args)
	if usage := (misuse{}); errors.As(err, &usage) {
		return i.refuse(usage.what)
	}
	return code, err
}

func (i invocation) flagSet() *flag.FlagSet {
	fs := flag.NewFlagSet(i.path, flag.ContinueOnError)
	// The error is printed once, by Main, with the usage line under it.
	fs.SetOutput(io.Discard)
	if i.Flags != nil {
		i.Flags(fs)
	}
	return fs
}

func (i invocation) parse(fs *flag.FlagSet, args []string) ([]string, error) {
	switch i.Parsing {
	case noFlags:
		if len(args) == 1 && isHelpFlag(args[0]) {
			return nil, flag.ErrHelp
		}
		return args, nil
	case flagsFirst:
		err := fs.Parse(args)
		return fs.Args(), err
	case flagsAnywhere:
	}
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

func (i invocation) find(name string) (invocation, bool) {
	for _, c := range i.Subcommands {
		if c.Name == name || slices.Contains(c.Aliases, name) {
			return i.sub(c), true
		}
	}
	return invocation{}, false
}

func (i invocation) names() []string {
	var names []string
	for _, c := range i.Subcommands {
		if !c.Hidden {
			names = append(names, c.Name)
		}
	}
	return names
}

// refuse is a command line this command does not take: what is wrong with
// it, the line it does take, and where the rest is.
func (i invocation) refuse(what string) (int, error) {
	return cli.ExitUsage, fmt.Errorf("%s\nusage: %s\n`%s --help` says more", what, i.synopsis(), i.path)
}

// misuse is a command line only the command itself can tell is wrong.
type misuse struct{ what string }

func (m misuse) Error() string { return m.what }

func refuse(what string) (int, error) { return cli.ExitUsage, misuse{what} }

func isHelpFlag(arg string) bool { return arg == "-h" || arg == "-help" || arg == "--help" }

// message is what a person reads of err: a problem document as its title,
// its detail and its catalog code, which a script or an installer can match
// on when the words change.
func message(err error) string {
	var prob *problem.Error
	if !errors.As(err, &prob) {
		return err.Error()
	}
	text := prob.Title
	if prob.Detail != "" {
		text += ": " + prob.Detail
	}
	if prob.Code != "" {
		text += " (" + prob.Code + ")"
	}
	return text
}

// withApp builds the host agent and runs one command against it.
func withApp(ctx context.Context, env Env, fn func(context.Context, *cli.App) error) (int, error) {
	app, err := cli.New(env.Version)
	if err != nil {
		return cli.ExitFailure, err
	}
	// A command that ended a parent, or saw it end, is still ending the
	// children: this process is what does it.
	defer app.Children.Settle()
	return outcome(fn(ctx, app))
}

// withDelegation runs a command that talks to the running daemon over its
// socket rather than building a second copy of the host agent.
func withDelegation(env Env, fn func(cli.Delegation) error) (int, error) {
	d, err := cli.NewDelegation(env.Out)
	if err != nil {
		return cli.ExitFailure, err
	}
	return outcome(fn(d))
}

func outcome(err error) (int, error) { return cli.ExitCode(err), err }
