package cloud

import (
	"context"
	"errors"
	"os"
	"path/filepath"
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
	agy := fakeAgy(t, `echo 'Error: project not found: Payments'; exit 1
`)
	_, err := AntigravityStarter{Command: agy, Timeout: 10 * time.Second}.Start(context.Background(), remoteArgs)
	var p *problem.Error
	if !errors.As(err, &p) || p.Code != domain.ErrRemoteStart.Code {
		t.Fatalf("err = %v, want %s", err, domain.ErrRemoteStart.Code)
	}
	if p.Detail != "Error: project not found: Payments" {
		t.Fatalf("detail = %q", p.Detail)
	}
}

// The client echoes the task back, and a task about signing in is an
// ordinary one: it must not read as the host being signed out, which would
// fail a start whose conversation is already running at Google.
func TestARemoteStartWhoseTaskTalksAboutSignInStillStarts(t *testing.T) {
	agy := fakeAgy(t, `printf '> %s\r\n' "$4"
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

func isProblem(err error, want *problem.Error) bool {
	var p *problem.Error
	return errors.As(err, &p) && p.Code == want.Code
}
