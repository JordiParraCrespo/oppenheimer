package daemon

import (
	"context"
	"encoding/json"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link/linktest"
)

// logged is a harness whose log the test reads, at debug.
func logged(t *testing.T) (*placesHarness, *linktest.Log) {
	t.Helper()
	p, log := newPlacesHarness(t, t.TempDir(), "acct"), &linktest.Log{}
	p.h.logger = slog.New(slog.NewTextHandler(log, &slog.HandlerOptions{Level: slog.LevelDebug}))
	return p, log
}

// lines are log's lines that hold every one of parts.
func lines(log *linktest.Log, parts ...string) []string {
	var found []string
next:
	for line := range strings.Lines(log.String()) {
		for _, part := range parts {
			if !strings.Contains(line, part) {
				continue next
			}
		}
		found = append(found, line)
	}
	return found
}

// What breaks this: a session that would not stop at night, and a log that
// says "command failed" with an id nobody can place.
func TestACommandHasOneLineSayingHowItEnded(t *testing.T) {
	p, log := logged(t)
	release := make(chan struct{})
	p.h.lanes.run("s-1", func() { <-release })
	p.h.Message(t.Context(), message(t, link.TypeSessionStop, map[string]any{"commandId": "c-1", "sessionId": "s-1"}))
	time.Sleep(20 * time.Millisecond)
	close(release)

	deadline := time.Now().Add(5 * time.Second)
	for len(lines(log, "command.id=c-1")) == 0 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	about := lines(log, "command.id=c-1")
	if len(about) != 1 {
		t.Fatalf("%d lines about the command, want one:\n%s", len(about), log)
	}
	for _, part := range []string{
		"level=WARN", `msg="command failed"`, "command.type=session.stop", "command.session=s-1", "took=", "code=SES",
	} {
		if !strings.Contains(about[0], part) {
			t.Errorf("the line does not say %s: %s", part, about[0])
		}
	}
	if strings.Contains(about[0], "waited=0s") {
		t.Errorf("the line does not say it waited in its lane: %s", about[0])
	}
}

// What breaks this: a session stopped as it was being made, and a log that says
// its create was done.
func TestACreateThatAStopCutShortIsNotLoggedAsDone(t *testing.T) {
	h, _, git, _ := newCreateHarness(t)
	log := &linktest.Log{}
	h.logger = slog.New(slog.NewTextHandler(log, nil))
	h.Message(t.Context(), createMessage(t, "c-1"))
	h.Message(t.Context(), message(t, link.TypeSessionStop, map[string]any{"commandId": "c-2", "sessionId": sessionUnderTest}))
	defer close(git.release)

	for deadline := time.Now().Add(5 * time.Second); len(lines(log, "command.id=c-2")) == 0; time.Sleep(time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("the stop has no line:\n%s", log)
		}
	}
	if got := lines(log, "command.id=c-1"); len(got) != 1 || !strings.Contains(got[0], `msg="command cut short"`) {
		t.Fatalf("the create's line does not say it was cut short:\n%s", log)
	}
}

// What breaks this: what every command carries, a prompt or a folder, copied
// into a log that is sent along with a bug report.
func TestTheLineOfACommandThatWorkedNamesOnlyIDs(t *testing.T) {
	p, log := logged(t)
	folder := filepath.Join(t.TempDir(), "my-secret-place")
	if err := os.Mkdir(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	p.h.Message(t.Context(), message(t, link.TypeFsList, map[string]any{"commandId": "c-1", "path": folder}))
	p.h.lanes.close(5 * time.Second)

	if got := lines(log, "command.id=c-1", "level=DEBUG", "command.type=fs.list"); len(got) != 1 {
		t.Fatalf("a read is not one debug line:\n%s", log)
	}
	if strings.Contains(log.String(), "my-secret-place") {
		t.Fatalf("the log holds what the command carried:\n%s", log)
	}
}

// What breaks this: a bug met by one session's command ending the runner, and
// with it every terminal on the host.
func TestAPanicFailsItsCommandAndNothingElse(t *testing.T) {
	p, log := logged(t)
	bug := func() { panic("index out of range") }
	p.h.run("s-1", link.SessionRestart{CommandID: "in-a-lane", SessionID: "s-1"}, bug)
	p.h.beside(link.PortOpen{CommandID: "beside", SessionID: "s-1"}, bug)
	ran := make(chan struct{})
	p.h.lanes.run("s-1", func() { close(ran) })
	select {
	case <-ran:
	case <-time.After(5 * time.Second):
		t.Fatal("the lane did not go on after the panic")
	}

	deadline := time.Now().Add(5 * time.Second)
	for len(failures(p)) < 2 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	answered := map[string]string{}
	for _, failed := range failures(p) {
		answered[failed.CommandID] = failed.Code
	}
	if len(answered) != 2 || answered["in-a-lane"] != "RUNNER_500" || answered["beside"] != "RUNNER_500" {
		t.Fatalf("answered %v", answered)
	}
	if got := lines(log, "level=ERROR", "index out of range", "link_commands_test.go"); len(got) != 2 {
		t.Fatalf("the log does not say where it panicked:\n%s", log)
	}
}

// What breaks this: a create that panicked leaving the console on "starting"
// for ever, since only the event says a session failed.
func TestAPanicInACreateFailsItsSession(t *testing.T) {
	p, _ := logged(t)
	p.h.run("s-1", link.SessionCreate{CommandID: "c-1", SessionID: "s-1"}, func() { panic("bug") })
	p.h.lanes.close(5 * time.Second)
	if events := p.events("s-1"); len(events) != 1 || events[0].Kind != "session.failed" {
		t.Fatalf("events = %+v", events)
	}
}

// What breaks this: a message whose own taker panics on the read loop.
func TestAPanicOnTheReadLoopIsAnswered(t *testing.T) {
	p, _ := logged(t)
	p.h.messages().Add(link.On(func(link.DeviceDetach) { panic("bug") }))
	p.h.Message(context.Background(), link.Message{Type: link.TypeDeviceDetach, Raw: json.RawMessage(`{"commandId":"c-1"}`)})
	if got := failures(p); len(got) != 1 || got[0].CommandID != "c-1" {
		t.Fatalf("answered %+v", got)
	}
}
