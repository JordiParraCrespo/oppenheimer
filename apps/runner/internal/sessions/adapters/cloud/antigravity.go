package cloud

// Antigravity starts a conversation in Google's Remote Agents with the
// person's own `agy` CLI, signed in with their Google account: the plan
// (Google AI Pro or Ultra) pays for it, and the conversation runs on Google's
// machines against the Remote Agents project's own repositories, so the host
// checks nothing out.
//
// `agy --remote-agent --project=<project> --prompt-interactive <task>` opens
// the conversation in the project and sends it the task. Remote sessions have
// no print mode, so the client stays attached: once it has named the
// conversation, or its output has settled, it is sent end of input, and on its
// way out it prints how to resume, which names the conversation:
//
//	Resume with --remote-agent -c (or command below):
//	agy --remote-agent --conversation=<id>
//
// The conversation keeps running at Google once the client has gone.

import (
	"context"
	"io"
	"os"
	"os/exec"
	"regexp"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// AntigravityHome is where a person follows a conversation in Remote Agents:
// the CLI names no page for one, so the session links to the app on the web.
const AntigravityHome = "https://antigravity.google.com"

var (
	// conversationRef is the conversation's id as the CLI writes it: a
	// `<conversation://id>` link, or the `--conversation=id` of its resume
	// line (1.5.x).
	conversationRef = regexp.MustCompile(`conversation://([0-9A-Za-z][^>\s` + "`" + `]*)|--conversation[= ]([0-9A-Za-z][^\s` + "`" + `'"]*)`)
	// googleSignedOut is the CLI saying it holds no Google sign-in Remote
	// Agents takes, in the wordings seen in 1.5.x: no plan on the account,
	// or the browser sign-in it asks for in a terminal.
	googleSignedOut = regexp.MustCompile(`(?i)no licenses found|paste the authorization code|not (signed|logged) in|sign in with google`)
)

// AntigravityStarter runs `agy` for a Remote Agents conversation. The zero
// value runs `agy` from PATH with a two-minute limit.
type AntigravityStarter struct {
	// Command is the CLI to run; empty is "agy".
	Command string
	// Timeout bounds the whole start; zero is two minutes.
	Timeout time.Duration
	// Settle is how long the output stays still, once the task is sent,
	// before the client is told to leave; zero is eight seconds.
	Settle time.Duration
}

// Start opens the conversation with args, the CLI's own arguments
// (domain.Launch.RemoteStartArgs), from a scratch directory of its own, and
// answers with the conversation's id once the CLI has named it.
func (s AntigravityStarter) Start(ctx context.Context, args []string) (Started, error) {
	ctx, cancel := context.WithTimeout(ctx, s.timeout())
	defer cancel()

	dir, err := os.MkdirTemp("", "oppenheimer-antigravity-")
	if err != nil {
		return Started{}, domain.ErrRemoteStart.WithDetail("make a directory for agy: %v", err).WithCause(err)
	}
	defer func() { _ = os.RemoveAll(dir) }()

	cmd := exec.CommandContext(ctx, s.command(), args...) //nolint:gosec // the CLI by name, and every value one argument: no shell reads them
	cmd.Dir = dir
	cmd.Env = os.Environ()
	proc, term, err := startProcess(cmd)
	if err != nil {
		return Started{}, domain.ErrRemoteStart.WithDetail("run %s: %v", s.command(), err).WithCause(err)
	}
	defer proc.stop()
	defer func() { _ = term.Close() }()

	out := &transcript{}
	copied := make(chan struct{})
	go func() {
		_, _ = io.Copy(out, term)
		close(copied)
	}()

	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	lastLen, still := 0, time.Now()
	leaving := false
	for {
		select {
		case <-proc.exited:
			select {
			case <-copied:
			case <-time.After(time.Second):
			}
			if started, ok := parseConversation(out.String()); ok {
				return started, nil
			}
			return Started{}, remoteFailed(out.String(), proc.err)
		case <-tick.C:
			raw := out.String()
			if googleSignedOut.MatchString(clean(raw)) {
				return Started{}, domain.ErrRemoteSignIn.WithDetail("%s", lastWords(raw))
			}
			if len(raw) != lastLen {
				lastLen, still = len(raw), time.Now()
				continue
			}
			_, named := parseConversation(raw)
			if !leaving && (named || time.Since(still) >= s.settle()) {
				// End of input, twice: the first clears a line being typed,
				// the second leaves, and the resume line follows.
				leaving = true
				_, _ = term.Write([]byte{4})
				_, _ = term.Write([]byte{4})
			}
		case <-ctx.Done():
			if started, ok := parseConversation(out.String()); ok {
				return started, nil
			}
			return Started{}, domain.ErrRemoteStart.WithDetail(
				"agy --remote-agent named no conversation within %s: %s", s.timeout(), lastWords(out.String())).
				WithCause(ctx.Err())
		}
	}
}

// parseConversation is the conversation the CLI named, the last one it wrote:
// the resume line, which comes last, names the one it was in.
func parseConversation(raw string) (Started, bool) {
	matches := conversationRef.FindAllStringSubmatch(clean(raw), -1)
	if len(matches) == 0 {
		return Started{}, false
	}
	last := matches[len(matches)-1]
	id := last[1]
	if id == "" {
		id = last[2]
	}
	return Started{ID: id, URL: AntigravityHome}, true
}

func remoteFailed(raw string, waitErr error) error {
	detail := lastWords(raw)
	if detail == "" && waitErr != nil {
		detail = waitErr.Error()
	}
	if googleSignedOut.MatchString(clean(raw)) {
		return domain.ErrRemoteSignIn.WithDetail("%s", detail)
	}
	return domain.ErrRemoteStart.WithDetail("%s", detail)
}

func (s AntigravityStarter) command() string {
	if s.Command == "" {
		return "agy"
	}
	return s.Command
}

func (s AntigravityStarter) timeout() time.Duration {
	if s.Timeout <= 0 {
		return 2 * time.Minute
	}
	return s.Timeout
}

func (s AntigravityStarter) settle() time.Duration {
	if s.Settle <= 0 {
		return 8 * time.Second
	}
	return s.Settle
}
