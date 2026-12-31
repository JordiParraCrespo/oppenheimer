package git

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
	"github.com/jordiparracrespo/oppenheimer/packages/go/execx"
)

// command is how one git invocation runs.
type command struct {
	timeout time.Duration
	// dir is where git runs; empty is the runner's own directory.
	dir string
	// repo names the repository in a credential failure's detail.
	repo string
	// stdout keeps stdout alone: what is parsed (a diff, a list) must not
	// carry git's warnings on stderr.
	stdout bool
	// limit, when positive, bounds what is kept of the output, and cut, when
	// set, learns whether it was cut: a diff nobody bounded could hold the
	// runner's memory.
	limit int
	cut   *bool
	// index, when set, is the index file git reads in place of the
	// worktree's own (GIT_INDEX_FILE).
	index string
	// mark, when set, goes on the command line for endLeftover to find.
	mark string
}

// run executes git. Every invocation is non-interactive: a git that stops to
// ask a question would hang a session create forever. The session ctx is
// doing work for (domain.WithSession) is handed to the credential helper.
func (c *Client) run(ctx context.Context, how command, args ...string) (string, error) {
	session := domain.SessionOf(ctx)

	// A checkout writes its files from one worker per core: on a large tree
	// that halves the step a person waits on for a worktree.
	full := []string{"-c", "advice.detachedHead=false", "-c", "checkout.workers=0"}
	if c.credentialHelper != "" {
		// The empty value clears every helper the system, global and repo
		// config named before it (osxkeychain in Apple's system gitconfig, a
		// person's GCM): only the runner's helper is asked, so a token for
		// one session never comes from a keychain the host account filled.
		//
		// useHttpPath hands the helper the repository's path as well as its
		// host: a session over several repositories holds a token for each,
		// and the path is how the helper says which one git is fetching.
		full = append(full, "-c", "credential.helper=", "-c", "credential.helper="+c.credentialHelper,
			"-c", "credential.useHttpPath=true")
	}
	if how.mark != "" {
		full = append(full, "-c", how.mark)
	}
	full = append(full, args...)

	env := append(domain.GitEnviron(ctx, os.Environ()),
		"GIT_TERMINAL_PROMPT=0",
		"GIT_ASKPASS=",
		"GCM_INTERACTIVE=never",
		// git's words are read in this package (needsCredential) and it answers
		// in the person's language. LANGUAGE is the messages alone: LC_ALL
		// would also take UTF-8 away from the hooks and filters git runs.
		"LANGUAGE=C",
		// A `git status` would save a refreshed index, holding the lock the
		// agent's own `git add` or `git commit` needs at that moment.
		"GIT_OPTIONAL_LOCKS=0",
		// Always set, empty or not: the daemon's own environment must never
		// lend a command a session it is not for.
		SessionEnv+"="+session,
	)
	if how.index != "" {
		env = append(env, "GIT_INDEX_FILE="+how.index)
	}

	output := execx.Combined
	if how.stdout {
		output = execx.Stdout
	}
	res, err := execx.Run(ctx, execx.Spec{
		Name:    c.binary,
		Args:    full,
		Dir:     how.dir,
		Env:     env,
		Timeout: how.timeout,
		// git hands the network to helpers (`git-remote-https`, `ssh`) that
		// inherit its output: a cancel ends them with it, and whatever is
		// still holding that output is not waited for past waitDelay. git is
		// asked before it is killed: it takes its lock files with it, and the
		// clone or the worktree it had only half written.
		KillGroup: true,
		Grace:     endGrace,
		WaitDelay: waitDelay,
		Output:    output,
		Limit:     how.limit,
	})
	text := res.Out
	if how.cut != nil {
		*how.cut = res.OutTruncated
	}
	if err != nil {
		verb := strings.Join(args, " ")
		// TimedOut and Canceled read the context git ran under, so a deadline
		// the caller's context already had is reported as a timeout too.
		var failed *execx.Error
		timedOut := errors.As(err, &failed) && failed.TimedOut
		canceled := failed != nil && failed.Canceled
		err = execx.Cause(err)
		switch {
		case timedOut:
			return text, domain.ErrGitCommand.WithDetail(
				"git %s timed out after %s", verb, how.timeout).WithCause(err)
		case canceled:
			// git did not fail: the runner stopped waiting for it. Whatever
			// git printed last is not the reason — it may well be git saying
			// it succeeded — so it is not quoted.
			return text, domain.ErrGitAbandoned.WithDetail(
				"git %s was stopped before it finished, because the runner stopped waiting for it; "+
					"what it had done by then is still on disk and the next attempt takes it over", verb).
				WithCause(context.Canceled)
		case needsCredential(text):
			return text, credentialRefused(verb, how.repo, session).WithCause(err)
		}
		return text, domain.ErrGitCommand.WithDetail("git %s: %s", verb, lastLine(text, err)).WithCause(err)
	}
	return text, nil
}

// credentialSigns are the lines git prints when it gives up for want of a
// credential, each beside the git that prints it. `run` makes the runner's
// helper the only source and forbids a prompt (GIT_TERMINAL_PROMPT=0, an
// empty GIT_ASKPASS), so a helper that answered nothing ends in one of these.
var credentialSigns = []struct{ Git, Sign string }{
	// Upstream git, for a username or a password: "fatal: could not read
	// Username for 'https://github.com': terminal prompts disabled".
	{"upstream git, no username", "could not read Username"},
	{"upstream git, no password", "could not read Password"},
	{"upstream git, the prompt it may not show", "terminal prompts disabled"},
	// Apple's git (/usr/bin/git, the Xcode command-line tools) names neither:
	// "fatal: unable to get password from user".
	{"Apple git", "unable to get password from user"},
	// Any git, when the server refused the credential it was given.
	{"any git, a refused credential", "Authentication failed"},
}

// needsCredential recognises git giving up for want of a credential: it asked
// the helper, got nothing, and was not allowed to ask a person.
func needsCredential(out string) bool {
	for _, s := range credentialSigns {
		if strings.Contains(out, s.Sign) {
			return true
		}
	}
	return false
}

// credentialRefused says what a reader can act on. git's own words
// (credentialSigns) point at a prompt nobody was shown.
func credentialRefused(verb, repo, session string) *problem.Error {
	subject := "the repository"
	if repo != "" {
		subject = repo
	}
	if session == "" {
		return domain.ErrGitCredential.WithDetail(
			"git %s: %s is private and this command runs for no session, so there is no token to ask the "+
				"control plane for; start the session from the console instead", verb, subject)
	}
	return domain.ErrGitCredential.WithDetail(
		"git %s: %s is private and the runner got no token for session %s from the control plane; "+
			"check that the GitHub App installation can see %s and that this host is connected",
		verb, subject, session, subject)
}

func lastLine(out string, err error) string {
	lines := strings.Split(strings.TrimSpace(out), "\n")
	for i := len(lines) - 1; i >= 0; i-- {
		if line := strings.TrimSpace(lines[i]); line != "" {
			return line
		}
	}
	return fmt.Sprint(err)
}
