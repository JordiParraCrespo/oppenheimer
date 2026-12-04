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
	"errors"
	"io"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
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
	// Attached is the longest the client is left attached before it is told
	// to leave, however much it is still writing (a spinner, the agent's
	// steps); zero is thirty seconds.
	Attached time.Duration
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

	task := taskOf(args)
	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	began := time.Now()
	lastLen, still := 0, began
	var leftAt time.Time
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
			return Started{}, remoteFailed(out.String(), task, proc.err)
		case <-tick.C:
			// Whether the CLI is signed in is read only once it has ended
			// without a conversation: while it runs, the transcript holds the
			// task and the agent's words, which can say anything.
			raw := out.String()
			if len(raw) != lastLen {
				lastLen, still = len(raw), time.Now()
			}
			_, named := parseConversation(raw)
			switch {
			case leftAt.IsZero() && (named || time.Since(still) >= s.settle() || time.Since(began) >= s.attached()):
				// End of input, twice: the first clears a line being typed,
				// the second leaves, and the resume line follows.
				leftAt = time.Now()
				_, _ = term.Write([]byte{4, 4})
			case !leftAt.IsZero() && time.Since(leftAt) >= s.settle():
				// Still attached a settle later: interrupt it, which leaves
				// the same way.
				leftAt = time.Now()
				_, _ = term.Write([]byte{3, 3})
			}
		case <-ctx.Done():
			if started, ok := parseConversation(out.String()); ok {
				return started, nil
			}
			if failure := remoteFailed(out.String(), task, nil); isSignIn(failure) {
				return Started{}, failure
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

// remoteFailed is a start that ended without a conversation, signed out when
// the CLI said so outside the task it was given: the task is echoed back, and
// one about sign-in must not read as the host's.
func remoteFailed(raw, task string, waitErr error) error {
	detail := lastWords(raw)
	if detail == "" && waitErr != nil {
		detail = waitErr.Error()
	}
	said := clean(raw)
	if task != "" {
		said = strings.ReplaceAll(said, task, "")
	}
	if googleSignedOut.MatchString(said) {
		return domain.ErrRemoteSignIn.WithDetail("%s", detail)
	}
	return domain.ErrRemoteStart.WithDetail("%s", detail)
}

func isSignIn(err error) bool {
	var p *problem.Error
	return errors.As(err, &p) && p.Code == domain.ErrRemoteSignIn.Code
}

// taskOf is the task among the CLI's arguments: the word after
// `--prompt-interactive`, or none.
func taskOf(args []string) string {
	for i, arg := range args {
		if arg == "--prompt-interactive" && i+1 < len(args) {
			return args[i+1]
		}
	}
	return ""
}

func (s AntigravityStarter) attached() time.Duration {
	if s.Attached <= 0 {
		return 30 * time.Second
	}
	return s.Attached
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
