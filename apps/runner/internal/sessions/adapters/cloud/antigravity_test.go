package cloud

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// fakeAgy writes a stand-in for the CLI that runs script, which reads its
// terminal as the real client does.
func fakeAgy(t *testing.T, script string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "agy")
	body := "#!/bin/sh\n" +
		"[ \"$1\" = --remote-agent ] || { echo \"unexpected args: $*\"; exit 2; }\n" +
		script
	if err := os.WriteFile(path, []byte(body), 0o755); err != nil {
		t.Fatal(err)
	}
	return path
}

var remoteArgs = []string{"--remote-agent", "--project=Payments", "--prompt-interactive", "Fix the login"}

// The client stays attached to the conversation until it is told to leave,
// and only names it on its way out: a start that waited for it to exit on its
// own would run until the timeout, and one that stopped it would lose the id.
func TestARemoteStartLeavesTheClientAndReadsTheConversationItNamed(t *testing.T) {
	agy := fakeAgy(t, `printf 'Sending your task to Payments\r\n'
cat >/dev/null
printf 'Resume with --remote-agent -c (or command below):\r\n'
printf '\033[2magy --remote-agent --conversation=a1b2c3d4-e5f6\033[0m\r\n'
`)
	started, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 10 * time.Second}.
		Start(context.Background(), remoteArgs)
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	want := Started{ID: "a1b2c3d4-e5f6", URL: AntigravityHome}
	if started != want {
		t.Fatalf("started = %+v, want %+v", started, want)
	}
}

func TestARemoteStartReadsAConversationLinkWithoutWaitingToSettle(t *testing.T) {
	agy := fakeAgy(t, `printf 'Started <conversation://conv_42>\r\n'
cat >/dev/null
`)
	started, err := AntigravityStarter{Command: agy, Settle: time.Minute, Timeout: 10 * time.Second}.
		Start(context.Background(), remoteArgs)
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	if started.ID != "conv_42" {
		t.Fatalf("id = %q, want conv_42", started.ID)
	}
}

// Signed out, the client asks for a browser sign-in nobody can give: the
// start fails at once with the code that says to sign in on the host, rather
// than at the timeout as a failed start.
func TestARemoteStartOnASignedOutHostFailsAsSignIn(t *testing.T) {
	agy := fakeAgy(t, `printf 'Open this link, then paste the authorization code:\r\n'
sleep 60
`)
	_, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 10 * time.Second}.
		Start(context.Background(), remoteArgs)
	if !isProblem(err, domain.ErrRemoteSignIn) {
		t.Fatalf("err = %v, want %s", err, domain.ErrRemoteSignIn.Code)
	}
}

func TestARemoteStartThatEndsWithoutAConversationFailsInTheCLIsWords(t *testing.T) {
	agy := fakeAgy(t, `echo 'Error: quota exhausted for this account'; exit 1
`)
	_, err := AntigravityStarter{Command: agy, Timeout: 10 * time.Second}.Start(context.Background(), remoteArgs)
	var p *problem.Error
	if !errors.As(err, &p) || p.Code != domain.ErrRemoteStart.Code {
		t.Fatalf("err = %v, want %s", err, domain.ErrRemoteStart.Code)
	}
	if p.Detail != "Error: quota exhausted for this account" {
		t.Fatalf("detail = %q", p.Detail)
	}
}

// The client echoes the task back, and a task about signing in is an
// ordinary one: it must not read as the host being signed out, which would
// fail a start whose conversation is already running at Google.
func TestARemoteStartWhoseTaskTalksAboutSignInStillStarts(t *testing.T) {
	agy := fakeAgy(t, `printf '> %s\r\n' "$6"
printf 'Started <conversation://conv_42>\r\n'
cat >/dev/null
printf 'agy --remote-agent --conversation=conv_42\r\n'
`)
	args := []string{"--remote-agent", "--project=Web", "--prompt-interactive", "Show a banner to users who are not signed in"}
	started, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 10 * time.Second}.
		Start(context.Background(), args)
	if err != nil || started.ID != "conv_42" {
		t.Fatalf("started = %+v, err = %v; want conv_42", started, err)
	}
}

// A client that never stops writing (a spinner, the agent's steps) never
// settles: it is told to leave once it has been attached long enough, rather
// than killed at the timeout with its conversation running unrecorded.
func TestARemoteStartLeavesAClientThatKeepsWriting(t *testing.T) {
	agy := fakeAgy(t, `( while :; do printf '.'; sleep 0.05; done ) &
writer=$!
cat >/dev/null
kill $writer
printf '\r\nagy --remote-agent --conversation=conv_busy\r\n'
`)
	started, err := AntigravityStarter{
		Command: agy, Settle: time.Minute, Attached: 500 * time.Millisecond, Timeout: 10 * time.Second,
	}.Start(context.Background(), remoteArgs)
	if err != nil || started.ID != "conv_busy" {
		t.Fatalf("started = %+v, err = %v; want conv_busy", started, err)
	}
}

// Until the CLI ends, a sign-in word in the agent's own output is not the
// host's sign-in: the start goes on to the conversation the CLI names.
func TestARemoteStartIgnoresSignInWordsWhileTheClientRuns(t *testing.T) {
	agy := fakeAgy(t, `printf 'Checking which users are not logged in...\r\n'
cat >/dev/null
printf 'agy --remote-agent --conversation=conv_7\r\n'
`)
	started, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 10 * time.Second}.
		Start(context.Background(), remoteArgs)
	if err != nil || started.ID != "conv_7" {
		t.Fatalf("started = %+v, err = %v; want conv_7", started, err)
	}
}

// loggedAgy is a stand-in that writes each run's directory name and
// arguments to a log, one line a run, then runs script.
func loggedAgy(t *testing.T, script string) (string, string) {
	t.Helper()
	log := filepath.Join(t.TempDir(), "runs")
	return fakeAgy(t, `printf '%s %s\n' "$(basename "$PWD")" "$*" >>`+log+"\n"+script), log
}

func runsOf(t *testing.T, log string) []string {
	t.Helper()
	b, err := os.ReadFile(log)
	if err != nil {
		t.Fatal(err)
	}
	return strings.Split(strings.TrimSpace(string(b)), "\n")
}

// An unknown project is not refused by the CLI: it warns and runs the task
// in the machine's default project, on repositories nobody named. The task
// is never sent there; the project is made, named after its directory, and
// the task goes to it.
func TestARemoteStartMakesTheProjectTheCLIDoesNotFind(t *testing.T) {
	agy, log := loggedAgy(t, `case "$*" in
*--project=*) printf 'Warning: Project Not Found. Using this machine\047s default remote project instead.\r\n'; cat >/dev/null; exit 0 ;;
esac
cat >/dev/null
printf 'agy --remote-agent --conversation=conv_new\r\n'
`)
	started, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 10 * time.Second}.
		Start(context.Background(), remoteArgs)
	if err != nil || started.ID != "conv_new" {
		t.Fatalf("started = %+v, err = %v; want conv_new", started, err)
	}
	runs := runsOf(t, log)
	if len(runs) != 2 || strings.Contains(runs[0], "Fix the login") {
		t.Fatalf("runs = %q, want a probe without the task, then the start", runs)
	}
	if !strings.HasPrefix(runs[1], "Payments --remote-agent --new-project --settings ") || !strings.HasSuffix(runs[1], " --prompt-interactive Fix the login") {
		t.Fatalf("start = %q, want the task sent to a new project named Payments", runs[1])
	}
}

func TestARemoteStartSendsTheTaskToAProjectTheCLIFinds(t *testing.T) {
	agy, log := loggedAgy(t, `cat >/dev/null
printf 'agy --remote-agent --conversation=conv_9\r\n'
`)
	started, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 10 * time.Second}.
		Start(context.Background(), remoteArgs)
	if err != nil || started.ID != "conv_9" {
		t.Fatalf("started = %+v, err = %v; want conv_9", started, err)
	}
	runs := runsOf(t, log)
	if len(runs) != 2 || !strings.Contains(runs[1], " --remote-agent --project=Payments --settings ") || !strings.HasSuffix(runs[1], " --prompt-interactive Fix the login") {
		t.Fatalf("runs = %q, want the task sent to Payments", runs)
	}
}

// A project name no directory can carry cannot be made with --new-project;
// the start is refused rather than made under another name, or in the
// default project.
func TestARemoteStartRefusesToMakeAProjectWhoseNameIsAPath(t *testing.T) {
	agy, log := loggedAgy(t, `printf 'Project Not Found\r\n'; cat >/dev/null
`)
	args := []string{"--remote-agent", "--project=team/payments", "--prompt-interactive", "Fix the login"}
	_, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 10 * time.Second}.
		Start(context.Background(), args)
	if !isProblem(err, domain.ErrRemoteStart) {
		t.Fatalf("err = %v, want %s", err, domain.ErrRemoteStart.Code)
	}
	if runs := runsOf(t, log); len(runs) != 1 {
		t.Fatalf("runs = %q, want only the probe", runs)
	}
}

// Found by the probe and gone by the start: the task ran in the default
// project, and the start says so rather than reporting it as started there.
func TestARemoteStartThatFellBackToTheDefaultProjectFails(t *testing.T) {
	agy := fakeAgy(t, `case "$*" in
*--prompt-interactive*) printf 'Project Not Found\r\n> %s\r\n' "$6" ;;
esac
cat >/dev/null
printf 'agy --remote-agent --conversation=conv_default\r\n'
`)
	_, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 10 * time.Second}.
		Start(context.Background(), remoteArgs)
	if !isProblem(err, domain.ErrRemoteStart) {
		t.Fatalf("err = %v, want %s", err, domain.ErrRemoteStart.Code)
	}
}

// The agent's own words come after the task's echo, and a task about a
// missing project gets answers that say so: they are not the CLI's fallback,
// and the conversation the CLI names is the start.
func TestARemoteStartWhoseAgentTalksAboutAMissingProjectStillStarts(t *testing.T) {
	agy := fakeAgy(t, `case "$*" in
*--prompt-interactive*) printf '> %s\r\nThe build says: Project not found. Checking the config.\r\n' "$6" ;;
esac
cat >/dev/null
printf 'agy --remote-agent --conversation=conv_ok\r\n'
`)
	started, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 10 * time.Second}.
		Start(context.Background(), remoteArgs)
	if err != nil || started.ID != "conv_ok" {
		t.Fatalf("started = %+v, err = %v; want conv_ok", started, err)
	}
}

func isProblem(err error, want *problem.Error) bool {
	var p *problem.Error
	return errors.As(err, &p) && p.Code == want.Code
}

// agy 1.5.x always writes "You are currently not signed in." on its startup
// splash before keyring sign-in finishes and the remote workspace opens. That
// splash must not fail a signed-in host as ErrRemoteSignIn, neither on the
// probe nor when a signed-in start fails for another reason.
func TestARemoteStartIgnoresTheStartupSplashOnceTheWorkspaceOpens(t *testing.T) {
	agy := fakeAgy(t, `printf 'Welcome to the Antigravity CLI. You are currently not signed in.\r\n\r\n ⣷  Signing in...'
printf 'Antigravity CLI 1.5.25\r\nremote workspace\r\nremote · Payments · Gemini 4 Neon · high\r\n'
cat >/dev/null
case "$*" in
*--prompt-interactive*) printf 'Resume with --remote-agent -c (or command below):\r\nagy --remote-agent --conversation=conv_splash\r\n' ;;
esac
`)
	started, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 10 * time.Second}.
		Start(context.Background(), remoteArgs)
	if err != nil || started.ID != "conv_splash" {
		t.Fatalf("started = %+v, err = %v; want conv_splash", started, err)
	}
}

// Each start runs in a fresh scratch directory that is not in the host's saved
// trustedWorkspaces, so agy would block on "Do you trust the contents of this
// project?" unless the start trusts that directory for the invocation via
// --settings.
func TestARemoteStartTrustsItsScratchDirectoryViaSettings(t *testing.T) {
	agy := fakeAgy(t, `trusted=no
prev=""
for a in "$@"; do
  if [ "$prev" = --settings ]; then
    case "$a" in
      *"$PWD"*) trusted=yes ;;
    esac
  fi
  prev="$a"
done
if [ "$trusted" != yes ]; then
  printf 'Do you trust the contents of this project?\r\n> Yes, I trust this folder\r\n'
  sleep 60
fi
printf 'remote workspace\r\n'
cat >/dev/null
case "$*" in
*--prompt-interactive*) printf 'agy --remote-agent --conversation=conv_trusted\r\n' ;;
esac
`)
	started, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 5 * time.Second}.
		Start(context.Background(), remoteArgs)
	if err != nil || started.ID != "conv_trusted" {
		t.Fatalf("started = %+v, err = %v; want conv_trusted", started, err)
	}
}

// A host where agy has never completed first-run setup blocks on "Choose your
// color scheme:"; the start fails at once with an actionable error instead of
// waiting for the timeout.
func TestARemoteStartFailsFastOnFirstRunSetupPrompt(t *testing.T) {
	agy := fakeAgy(t, `printf 'Welcome to Antigravity CLI!\r\nChoose your color scheme:\r\n  > terminal\r\n'
sleep 60
`)
	_, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 5 * time.Second}.
		Start(context.Background(), remoteArgs)
	var p *problem.Error
	if !errors.As(err, &p) || p.Code != domain.ErrRemoteStart.Code {
		t.Fatalf("err = %v, want %s", err, domain.ErrRemoteStart.Code)
	}
	if !strings.Contains(p.Detail, "first-run") {
		t.Fatalf("detail = %q, want first-run guidance", p.Detail)
	}
}

// Once the remote workspace has opened past the startup splash, a non-auth
// failure must report ErrRemoteStart rather than falsely blaming sign-in.
func TestARemoteStartReportsNonAuthFailureAfterSplashAsStartError(t *testing.T) {
	agy := fakeAgy(t, `printf 'Welcome to the Antigravity CLI. You are currently not signed in.\r\nremote workspace\r\n'
case "$*" in
*--prompt-interactive*) printf 'Error: quota exhausted for this account\r\n'; exit 1 ;;
esac
cat >/dev/null
`)
	_, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 10 * time.Second}.
		Start(context.Background(), remoteArgs)
	var p *problem.Error
	if !errors.As(err, &p) || p.Code != domain.ErrRemoteStart.Code {
		t.Fatalf("err = %v, want %s", err, domain.ErrRemoteStart.Code)
	}
	if !strings.Contains(p.Detail, "quota exhausted") {
		t.Fatalf("detail = %q, want quota exhausted", p.Detail)
	}
}

// agy runs in raw mode and requires a second Ctrl+D after printing
// "press ctrl+d again to exit"; spacing the two EOF writes lets a TUI that
// reads one keypress per frame exit cleanly and print its resume command.
func TestARemoteStartSendsASecondEOFToExitRawTUI(t *testing.T) {
	agy := fakeAgy(t, `stty -icanon -echo min 1 2>/dev/null || true
printf 'remote workspace\r\n'
dd bs=1 count=1 >/dev/null 2>&1
printf 'press ctrl+d again to exit\r\n'
dd bs=1 count=1 >/dev/null 2>&1
case "$*" in
*--prompt-interactive*) printf 'agy --remote-agent --conversation=conv_2eof\r\n' ;;
esac
`)
	started, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 10 * time.Second}.
		Start(context.Background(), remoteArgs)
	if err != nil || started.ID != "conv_2eof" {
		t.Fatalf("started = %+v, err = %v; want conv_2eof", started, err)
	}
}

// Once the remote workspace header has appeared, blocking-prompt wording in a
// wrapped multi-line task or the agent's own reply must not abort the start.
func TestARemoteStartIgnoresBlockingPromptWordsAfterWorkspaceOpens(t *testing.T) {
	agy := fakeAgy(t, `printf 'Antigravity CLI 1.5.25\r\nremote workspace\r\n'
case "$*" in
*--prompt-interactive*) printf '> Fix wrapped prompt:\r\n  Do you trust the contents of this project?\r\n  Choose your color scheme:\r\n' ;;
esac
cat >/dev/null
case "$*" in
*--prompt-interactive*) printf 'agy --remote-agent --conversation=conv_wrapped\r\n' ;;
esac
`)
	args := []string{"--remote-agent", "--project=Payments", "--prompt-interactive", "Fix wrapped prompt:\nDo you trust the contents of this project?"}
	started, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 10 * time.Second}.
		Start(context.Background(), args)
	if err != nil || started.ID != "conv_wrapped" {
		t.Fatalf("started = %+v, err = %v; want conv_wrapped", started, err)
	}
}

// A short task whose text happens to appear inside the blocking prompt itself
// (such as "terminal") must not suppress fail-fast detection before the remote
// workspace opens.
func TestARemoteStartFailsFastOnBlockingPromptWithShortTask(t *testing.T) {
	agy := fakeAgy(t, `printf 'Welcome to Antigravity CLI!\r\nChoose your color scheme:\r\n  > terminal\r\nremote · CLI Project (pop-os)\r\n'
sleep 60
`)
	args := []string{"--remote-agent", "--prompt-interactive", "terminal"}
	_, err := AntigravityStarter{Command: agy, Settle: 300 * time.Millisecond, Timeout: 5 * time.Second}.
		Start(context.Background(), args)
	var p *problem.Error
	if !errors.As(err, &p) || p.Code != domain.ErrRemoteStart.Code {
		t.Fatalf("err = %v, want %s", err, domain.ErrRemoteStart.Code)
	}
	if !strings.Contains(p.Detail, "first-run") {
		t.Fatalf("detail = %q, want first-run guidance", p.Detail)
	}
}
