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
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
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
	// googleSignedOutExplicit are wordings that only appear when agy holds no
	// usable Google sign-in for Remote Agents (never on its startup splash).
	googleSignedOutExplicit = regexp.MustCompile(`(?i)no licenses found|paste the authorization code|sign in with google|select google cloud sign-in|credentials are expired or revoked|no authentication methods available`)
	// googleSignedOutSplash appears on every agy 1.5.x startup banner while
	// keyring sign-in is still loading ("You are currently not signed in."). It
	// only indicates a signed-out host when the CLI never reaches the remote
	// workspace.
	googleSignedOutSplash = regexp.MustCompile(`(?i)not (signed|logged) in`)
	// remoteWorkspaceReady is the signed-in remote TUI header or status bar.
	remoteWorkspaceReady = regexp.MustCompile(`(?i)remote workspace|remote\s+·\s+`)
	// remoteWorkspaceHeader appears in the TUI header only after agy clears
	// sign-in, onboarding, and workspace trust prompts (unlike the footer
	// status bar, which can still render behind those prompts).
	remoteWorkspaceHeader = regexp.MustCompile(`(?i)remote workspace`)
	// projectMissing is the CLI saying it found no remote project by the name
	// or id it was given and fell back to the machine's default one, in the
	// wordings Google's docs give ("Project Not Found"; "uses this machine's
	// default remote project instead"). A rewording only loses the early
	// stop: the task then runs where the CLI puts it.
	projectMissing = regexp.MustCompile(`(?i)project not found|machine'?s default remote project`)
)

// remoteBlockingPrompts are interactive prompts agy shows before entering the
// remote workspace that nobody can answer during a non-interactive cloud start.
var remoteBlockingPrompts = []blockingPrompt{
	{seen: "Do you trust the contents of this project?", detail: func(dir string) string {
		return "agy asked whether to trust " + dir + ", and nobody is there to answer"
	}},
	{seen: "Choose your color scheme:", detail: func(string) string {
		return "agy asked for first-run setup, and nobody is there to answer: run agy once on this host, then try again"
	}},
}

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
	// steps); zero is fifteen seconds.
	Attached time.Duration
}

// Start opens the conversation with args, the CLI's own arguments
// (domain.Launch.RemoteStartArgs), from a scratch directory of its own, and
// answers with the conversation's id once the CLI has named it.
//
// An unknown `--project` is not refused by the CLI: it warns and runs the
// task in the machine's default remote project, on repositories the session
// never named. So the project is looked up first, with the CLI opened on it
// and no task: a project it does not find is made with `--new-project`, which
// names it after the directory it runs in, and the task goes there.
func (s AntigravityStarter) Start(ctx context.Context, args []string) (Started, error) {
	ctx, cancel := context.WithTimeout(ctx, s.timeout())
	defer cancel()

	scratch, err := os.MkdirTemp("", "oppenheimer-antigravity-")
	if err != nil {
		return Started{}, domain.ErrRemoteStart.WithDetail("make a directory for agy: %v", err).WithCause(err)
	}
	defer func() { _ = os.RemoveAll(scratch) }()

	task := taskOf(args)
	dir := scratch
	if project, at := projectOf(args); at >= 0 {
		probe, err := s.attach(ctx, scratch, withoutTask(args), projectMissing.MatchString)
		switch {
		case probe.stopped:
			dir, args, err = newProjectArgs(scratch, project, args, at)
			if err != nil {
				return Started{}, err
			}
		case probe.blocked != "":
			return Started{}, domain.ErrRemoteStart.WithDetail("%s: %s", probe.blocked, lastWords(probe.raw))
		case ctx.Err() != nil:
			return Started{}, domain.ErrRemoteStart.WithDetail(
				"agy --remote-agent did not open the remote project %q within %s: %s", project, s.timeout(), lastWords(probe.raw)).
				WithCause(err)
		case !named(probe.raw) && isSignedOutText(clean(probe.raw)):
			// Read as the run's is: only from a CLI that named nothing.
			return Started{}, domain.ErrRemoteSignIn.WithDetail("%s", lastWords(probe.raw))
		case err != nil && !probe.interrupted:
			return Started{}, remoteFailed(probe.raw, "", err)
		}
	}

	run, err := s.attach(ctx, dir, args, nil)
	if run.blocked != "" {
		return Started{}, domain.ErrRemoteStart.WithDetail("%s: %s", run.blocked, lastWords(run.raw))
	}
	if projectMissing.MatchString(beforeTask(clean(run.raw), task)) {
		// Found a moment ago and gone now: the task ran in the default
		// project, which is said rather than reported as started, with the
		// conversation it named so it can still be found.
		started, _ := parseConversation(run.raw)
		return Started{}, domain.ErrRemoteStart.WithDetail(
			"agy did not find the remote project and sent the task to this machine's default remote project (conversation %q): %s",
			started.ID, lastWords(run.raw))
	}
	if started, ok := parseConversation(run.raw); ok {
		return started, nil
	}
	if ctx.Err() == nil {
		return Started{}, remoteFailed(run.raw, task, err)
	}
	if failure := remoteFailed(run.raw, task, nil); isSignIn(failure) {
		return Started{}, failure
	}
	return Started{}, domain.ErrRemoteStart.WithDetail(
		"agy --remote-agent named no conversation within %s: %s", s.timeout(), lastWords(run.raw)).
		WithCause(ctx.Err())
}

// attachment is what one run of the CLI wrote, whether it was stopped because
// stopOn saw what it waited for, or blocked on an interactive startup prompt.
type attachment struct {
	raw         string
	stopped     bool
	blocked     string
	interrupted bool
}

// attach runs the CLI with args in dir under a terminal and tells it to leave
// once it names a conversation, goes quiet, or has been attached long enough;
// stopOn, when given, ends it at once on what it is looking for. The error is
// how the CLI exited, or the context's when it ran out first.
func (s AntigravityStarter) attach(ctx context.Context, dir string, args []string, stopOn func(string) bool) (attachment, error) {
	argv := withTrustedWorkspace(dir, args)
	cmd := exec.CommandContext(ctx, s.command(), argv...) //nolint:gosec // the CLI by name, and every value one argument: no shell reads them
	cmd.Dir = dir
	cmd.Env = os.Environ()
	proc, term, err := startProcess(cmd)
	if err != nil {
		return attachment{}, domain.ErrRemoteStart.WithDetail("run %s: %v", s.command(), err).WithCause(err)
	}
	defer proc.stop()
	defer func() { _ = term.Close() }()

	out := &transcript{}
	copied := make(chan struct{})
	crash.Go("reading a cloud start", func() {
		defer close(copied)
		_, _ = io.Copy(out, term)
	})

	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	began := time.Now()
	lastLen, still := 0, began
	var leftAt time.Time
	var secondEOF, interrupted bool
	secondEOFDelay := min(400*time.Millisecond, s.settle()/2)
	for {
		select {
		case <-proc.exited:
			select {
			case <-copied:
			case <-time.After(time.Second):
			}
			return attachment{raw: out.String(), interrupted: interrupted}, proc.err
		case <-tick.C:
			// Whether the CLI is signed in is read only once it has ended
			// without a conversation: while it runs, the transcript holds the
			// task and the agent's words, which can say anything.
			raw := out.String()
			cleaned := clean(raw)
			if stopOn != nil && stopOn(cleaned) {
				return attachment{raw: raw, stopped: true}, nil
			}
			if prompt, ok := blockedRemoteOn(cleaned); ok {
				return attachment{raw: raw, blocked: prompt.detail(dir)}, nil
			}
			if len(raw) != lastLen {
				lastLen, still = len(raw), time.Now()
			}
			_, named := parseConversation(raw)
			switch {
			case leftAt.IsZero() && (named || time.Since(still) >= s.settle() || time.Since(began) >= s.attached()):
				// End of input, spaced into two writes: agy asks to "press
				// ctrl+d again to exit", and spacing the second byte keeps a
				// busy TUI from coalescing both into one keypress.
				leftAt = time.Now()
				_, _ = term.Write([]byte{4})
			case !leftAt.IsZero() && !secondEOF && time.Since(leftAt) >= secondEOFDelay:
				secondEOF = true
				leftAt = time.Now()
				_, _ = term.Write([]byte{4})
			case !leftAt.IsZero() && secondEOF && time.Since(leftAt) >= s.settle():
				// Still attached a settle after the second EOF: interrupt it,
				// which leaves the same way.
				leftAt = time.Now()
				interrupted = true
				_, _ = term.Write([]byte{3, 3})
			}
		case <-ctx.Done():
			return attachment{raw: out.String(), interrupted: interrupted}, ctx.Err()
		}
	}
}

// withTrustedWorkspace adds `--settings {"trustedWorkspaces":[...]}` for this
// invocation only so agy does not block on "Do you trust the contents of this
// project?" in a scratch directory, without touching the host's settings.json.
// Both dir and its symlink-resolved path (e.g. /private/var on macOS) are
// included, placed before `--prompt-interactive` when present.
func withTrustedWorkspace(dir string, args []string) []string {
	dirs := []string{dir}
	if resolved, err := filepath.EvalSymlinks(dir); err == nil && resolved != "" && resolved != dir {
		dirs = append(dirs, resolved)
	}
	settings, err := json.Marshal(struct {
		TrustedWorkspaces []string `json:"trustedWorkspaces"`
	}{TrustedWorkspaces: dirs})
	if err != nil {
		return args
	}
	at := len(args)
	for i, arg := range args {
		if arg == "--prompt-interactive" {
			at = i
			break
		}
	}
	out := make([]string, 0, len(args)+2)
	out = append(out, args[:at]...)
	out = append(out, "--settings", string(settings))
	out = append(out, args[at:]...)
	return out
}

func blockedRemoteOn(cleaned string) (blockingPrompt, bool) {
	if remoteWorkspaceHeader.MatchString(cleaned) {
		return blockingPrompt{}, false
	}
	for _, prompt := range remoteBlockingPrompts {
		if strings.Contains(cleaned, prompt.seen) {
			return prompt, true
		}
	}
	return blockingPrompt{}, false
}

func isSignedOutText(said string) bool {
	if googleSignedOutExplicit.MatchString(said) {
		return true
	}
	return googleSignedOutSplash.MatchString(said) && !remoteWorkspaceReady.MatchString(said)
}

// newProjectArgs is the start that makes the remote project the CLI did not
// find: `--new-project` in place of `--project=<name>`, run from a directory
// named project, since the CLI names a new project after its directory. A
// name no directory can carry is refused, rather than made under another.
func newProjectArgs(scratch, project string, args []string, at int) (string, []string, error) {
	if project == "." || project == ".." || strings.ContainsAny(project, "/\\\x00") {
		return "", nil, domain.ErrRemoteStart.WithDetail(
			"there is no remote project named %q, and a directory cannot carry that name to make one: create it in Antigravity", project)
	}
	dir := filepath.Join(scratch, project)
	root, err := os.OpenRoot(scratch)
	if err != nil {
		return "", nil, domain.ErrRemoteStart.WithDetail("open scratch directory for agy: %v", err).WithCause(err)
	}
	defer func() { _ = root.Close() }()
	if err := root.Mkdir(project, 0o700); err != nil {
		return "", nil, domain.ErrRemoteStart.WithDetail("make a directory named %q for agy: %v", project, err).WithCause(err)
	}
	next := append(append(append([]string(nil), args[:at]...), "--new-project"), args[at+1:]...)
	return dir, next, nil
}

func named(raw string) bool {
	_, ok := parseConversation(raw)
	return ok
}

// beforeTask is what the CLI wrote before it echoed the task: where it says
// which project it opened. Past the echo is the agent's own output, which can
// say anything, so with no echo nothing is read.
func beforeTask(transcript, task string) string {
	at := strings.Index(transcript, task)
	if task == "" || at < 0 {
		return ""
	}
	return transcript[:at]
}

// projectOf is the remote project among the CLI's arguments and where its
// word is, or -1.
func projectOf(args []string) (string, int) {
	for i, arg := range args {
		if name, ok := strings.CutPrefix(arg, "--project="); ok {
			return name, i
		}
	}
	return "", -1
}

// withoutTask is args with no `--prompt-interactive <task>`: the CLI opened
// on the project, with nothing sent to it.
func withoutTask(args []string) []string {
	out := make([]string, 0, len(args))
	for i := 0; i < len(args); i++ {
		if args[i] == "--prompt-interactive" {
			i++
			continue
		}
		out = append(out, args[i])
	}
	return out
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
	if isSignedOutText(said) {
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
		return 15 * time.Second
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
