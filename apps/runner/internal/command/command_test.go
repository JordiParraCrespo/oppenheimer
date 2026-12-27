package command

import (
	"bytes"
	"context"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// runLine runs one command line on a machine that is not paired and has no
// daemon, so a line that is accepted gets no further than that.
func runLine(t *testing.T, args ...string) (code int, stdout, stderr string) {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	for _, name := range []string{
		"OPPENHEIMER_HOME", "OPPENHEIMER_SESSION", "OPPENHEIMER_SOCKET",
		EnvRegistrationToken, EnvRegistrationAccount, "CLICOLOR_FORCE", "FORCE_COLOR",
	} {
		t.Setenv(name, "")
	}
	var out, errs bytes.Buffer
	code = Main(context.Background(), args, Env{Version: "1.2.3", In: strings.NewReader(""), Out: &out, Err: &errs})
	return code, out.String(), errs.String()
}

// everyCommand calls visit with each command below the root and the words
// that reach it.
func everyCommand(visit func(words []string, i invocation)) {
	var walk func([]string, invocation)
	walk = func(words []string, i invocation) {
		for _, c := range i.Subcommands {
			reached := append(slices.Clone(words), c.Name)
			visit(reached, i.sub(c))
			walk(reached, i.sub(c))
		}
	}
	walk(nil, invocation{root(), "runner"})
}

// Asking for help is not a mistake, and never runs the command: `runner run
// --help` once started the agent.
func TestHelpOnEveryCommandPrintsItsUsageAndExitsZero(t *testing.T) {
	everyCommand(func(words []string, i invocation) {
		for _, flag := range []string{"--help", "-h"} {
			code, stdout, stderr := runLine(t, append(slices.Clone(words), flag)...)
			if code != cli.ExitOK || stderr != "" || !strings.HasPrefix(stdout, "usage: "+i.synopsis()+"\n") {
				t.Errorf("runner %s %s: exit %d, stdout %q, stderr %q", strings.Join(words, " "), flag, code, stdout, stderr)
			}
		}
	})
}

var namedFlag = regexp.MustCompile(`--([a-z][a-z-]*)`)

// The one-line usage is written by hand beside the flags; a flag renamed in
// one and not the other sends people to a flag that does not exist.
func TestEveryCommandIsListedWithFlagsItTakes(t *testing.T) {
	_, overview, _ := runLine(t, "help")
	everyCommand(func(words []string, i invocation) {
		name := strings.Join(words, " ")
		if i.Hidden || len(i.Subcommands) > 0 {
			return
		}
		if i.Summary == "" || !strings.Contains(overview, strings.SplitN(i.Summary, "\n", 2)[0]) {
			t.Errorf("%s is not described in `runner help`", name)
		}
		if i.Parsing == noFlags {
			return
		}
		flags := i.flagSet()
		for _, match := range namedFlag.FindAllStringSubmatch(i.Usage, -1) {
			if flags.Lookup(match[1]) == nil {
				t.Errorf("the usage of %s names --%s, which it does not take", name, match[1])
			}
		}
	})
}

// A second command under a taken name would never run.
func TestNoTwoCommandsShareAName(t *testing.T) {
	check := func(name string, group []*Command) {
		seen := map[string]bool{"help": true}
		for _, c := range group {
			for _, word := range append([]string{c.Name}, c.Aliases...) {
				if seen[word] {
					t.Errorf("%s %s is defined twice", name, word)
				}
				seen[word] = true
			}
		}
	}
	check("runner", root().Subcommands)
	everyCommand(func(words []string, i invocation) { check(strings.Join(words, " "), i.Subcommands) })
}

// What a command does not understand stops it before it does anything, and
// the error names the mistake instead of printing the whole help.
func TestALineTheCommandDoesNotUnderstandIsRefused(t *testing.T) {
	for _, tc := range []struct {
		line []string
		want string
	}{
		{[]string{"install", "stray", "--print"}, "unexpected argument \"stray\"\nusage: runner install [--print]\n"},
		{[]string{"uninstall", "--keep-identity", "now"}, `unexpected argument "now"`},
		{[]string{"status", "--json"}, "flag provided but not defined: -json"},
		{[]string{"run", "stray"}, `unexpected argument "stray"`},
		{[]string{"nope"}, "unknown command \"nope\"\nusage: runner [command]\n"},
		{[]string{"help", "nope"}, `unknown command "nope"`},
		{[]string{"sessions", "nope"}, `unknown command "nope"`},
		{[]string{"agents"}, "a command is missing: update, ready, install"},
		{[]string{"unpair"}, "an argument is missing\nusage: runner unpair <account>"},
		{[]string{"sessions", "keep", "a", "b"}, `unexpected argument "b"`},
		{[]string{"sessions", "create"}, "--repo is required"},
		{[]string{"sessions", "watch-pr", "soon"}, "\"soon\" is not a pull request's number"},
		{[]string{"register", "--url", "https://x.test"}, "--url are required"},
		{[]string{"bot", "job", "start", "--", "make"}, "--name is required\nusage: opp job start"},
		{[]string{"remote-control", "off"}, "set for your account in the console"},
	} {
		code, stdout, stderr := runLine(t, tc.line...)
		if code != cli.ExitUsage || stdout != "" || !strings.Contains(stderr, tc.want) {
			t.Errorf("runner %s: exit %d, stdout %q, stderr %q", strings.Join(tc.line, " "), code, stdout, stderr)
		}
		if lines := strings.Count(stderr, "\n"); lines > 3 {
			t.Errorf("runner %s: %d lines of error", strings.Join(tc.line, " "), lines)
		}
	}
}

// Text an agent sends may start with a dash or name a flag, and a job's
// command line is the job's own.
func TestTextAndOtherProgramsArgumentsAreNotReadAsFlags(t *testing.T) {
	for _, line := range [][]string{
		{"sessions", "report", "- two bugs fixed"},
		{"sessions", "notify", "--force", "was", "needed"},
		{"sessions", "send", "abc", "--help"},
		{"sessions", "wake-in", "30m", "-check the deploy"},
		{"bot", "job", "start", "--name", "build", "--", "make", "--help"},
		{"bot", "job", "start", "--name", "build", "make", "-j", "4"},
	} {
		code, stdout, stderr := runLine(t, line...)
		if code == cli.ExitUsage || code == cli.ExitOK {
			t.Errorf("runner %s: exit %d, stdout %q, stderr %q; want it to reach for the daemon", strings.Join(line, " "), code, stdout, stderr)
		}
	}
}

// `sessions close abc --force` is how a person types it.
func TestFlagsMayFollowTheArguments(t *testing.T) {
	for _, line := range [][]string{
		{"sessions", "close", "abc", "--no-push", "--force"},
		{"sessions", "close", "--no-push", "abc", "--force"},
		{"unpair", "acct_1", "--yes"},
	} {
		if code, _, stderr := runLine(t, line...); code == cli.ExitUsage {
			t.Errorf("runner %s: exit %d, stderr %q; want the line accepted", strings.Join(line, " "), code, stderr)
		}
	}
}
