package domain

import (
	"encoding/base64"
	"sort"
	"strings"
)

// CommandLine is the one string tmux runs in window 0: the level's
// environment, the agent's command and the launch argv, each word quoted for a
// POSIX shell so a prompt with spaces, quotes or a `$` stays one argument.
// Empty when there is nothing to launch — the blank terminal, whose command is
// empty, or an agent the catalog has no row for — and tmux starts the login
// shell.
//
// Environment is spelled `env NAME=value …`: env(1) rather than a shell
// assignment, because tmux hands the line to the user's own shell and not
// every shell spells assignments the POSIX way, and on the command line rather
// than in the tmux session's environment, so only window 0 gets it and a
// shell tab opened beside the agent does not.
//
// Wrap leads the line, so the wrapper is the pane's process and the agent,
// its environment included, runs under it.
func (l Launch) CommandLine(agent Agent) string {
	command := agent.Command()
	if command == "" {
		return ""
	}
	words := append([]string(nil), l.Wrap...)
	if env := l.Env(agent); len(env) > 0 {
		names := make([]string, 0, len(env))
		for name := range env {
			names = append(names, name)
		}
		sort.Strings(names)
		words = append(words, "env")
		for _, name := range names {
			words = append(words, name+"="+env[name])
		}
	}
	words = append(words, command)
	words = append(words, l.Args(agent)...)
	quoted := make([]string, len(words))
	for i, word := range words {
		quoted[i] = shellQuote(word)
	}
	return strings.Join(quoted, " ")
}

// MissingAgentCommandLine is what a window runs in place of line when the
// agent's executable, command, is not on this host. Launched as it is, the
// pane would exit at once and take the whole session with it. Instead the
// window says the agent is missing and how to install it (install, the
// command to run, or "" when the runner installs nothing for it) from the
// terminal beside it, then waits: once ready, the runner's own answer, says
// the agent is there and nothing is installing or updating it, line runs,
// with everything the launch carried, the first task included. ready prints
// where the agent is, which goes first on PATH: the person's shell may have
// found it where the runner's PATH does not reach. With no ready, the window
// asks sh, which cannot tell an install still being written from a finished
// one.
//
// started, when given, is a file the window writes the moment it stops
// dropping what is typed, just before line runs: the runner reads it as the
// handoff, since the agent on PATH alone does not mean the window has
// started it (it may still wait on an install's lock, or on its next look).
//
// The window never runs a shell itself. Prompts, a bot's messages and a
// child's report are typed into the agent's window; a shell there would run
// them as commands, outside the agent's permission mode. While it waits, the
// window reads and drops whatever is typed, unechoed and byte by byte, so
// nothing sent meanwhile reaches the agent later as a stale task; the
// terminal's settings are put back before the agent starts. Ctrl-C ends a
// wait, not the window: the trap is a handler, not an ignore, so the agent
// does not inherit it, and the reader runs in the background, where sh
// ignores the interrupt.
//
// tmux hands the result to the person's own shell, which may not be POSIX:
// fish reads `\'` inside single quotes as an escape, so line, already quoted
// for sh, cannot be quoted a second time. The script is sh's, sent as base64
// down a pipe, which every shell spells the same way and which leaves no
// quote for any of them to read. The pipe is sh's stdin, so the agent takes
// its own from the terminal.
func MissingAgentCommandLine(command, install string, ready []string, line, started string) string {
	how := "Install it from the terminal beside this one, the way its own documentation says."
	if install != "" {
		how = "Install it from the terminal beside this one: " + install
	}
	notice := []string{
		"",
		"`" + command + "` is not installed on this host.",
		how,
		"This window starts it as soon as it is installed.",
		"",
	}
	quoted := make([]string, len(notice))
	for i, text := range notice {
		quoted[i] = shellQuote(text)
	}
	ask := "command -v " + shellQuote(command)
	if len(ready) > 0 {
		words := make([]string, len(ready))
		for i, word := range ready {
			words[i] = shellQuote(word)
		}
		ask = strings.Join(words, " ")
	}
	handoff := ""
	if started != "" {
		handoff = ": >" + shellQuote(started) + " 2>/dev/null\n"
	}
	script := "trap true INT\n" +
		"printf '%s\\n' " + strings.Join(quoted, " ") + "\n" +
		"saved=$(stty -g </dev/tty 2>/dev/null)\n" +
		"stty -echo -icanon min 1 </dev/tty 2>/dev/null\n" +
		"cat </dev/tty >/dev/null &\n" +
		"drop=$!\n" +
		"until found=$(" + ask + " 2>/dev/null) && [ -n \"$found\" ]; do sleep 2; done\n" +
		"kill \"$drop\" 2>/dev/null\n" +
		`[ -n "$saved" ] && stty "$saved" </dev/tty 2>/dev/null` + "\n" +
		`PATH="${found%/*}:$PATH"` + "\n" +
		handoff +
		"exec " + line + " </dev/tty\n"
	return "echo " + base64.StdEncoding.EncodeToString([]byte(script)) + " | base64 --decode | sh"
}

// shellQuote single-quotes a word for sh. The only character a single-quoted
// word cannot contain is the quote itself, so each one closes the quote,
// adds an escaped quote and reopens it.
func shellQuote(word string) string {
	if word == "" {
		return "''"
	}
	safe := true
	for _, r := range word {
		letter := r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z'
		digit := r >= '0' && r <= '9'
		if !letter && !digit && !strings.ContainsRune("-_./=:@,+", r) {
			safe = false
			break
		}
	}
	if safe {
		return word
	}
	return "'" + strings.ReplaceAll(word, "'", `'\''`) + "'"
}
