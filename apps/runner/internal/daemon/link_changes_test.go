package daemon

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	sessionslink "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/linkhandler"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// changesRoute is the route the harness's handler reads changes through.
func changesRoute(p *placesHarness) *sessionslink.Handler {
	for _, route := range p.h.routes {
		if h, ok := route.(*sessionslink.Handler); ok {
			return h
		}
	}
	return nil
}

func isSessionChanges(commandID string) func(any) bool {
	return func(m any) bool {
		reply, ok := m.(link.SessionChanges)
		return ok && reply.CommandID == commandID
	}
}

// A read answers under its command with the session's checkouts as arrays,
// never null, which the control plane refuses: a folder session has none.
// A session the host does not hold is SESS_001.
func TestAChangesReadAnswersWithTheCheckoutsOrACode(t *testing.T) {
	p := newPlacesHarness(t, t.TempDir(), "acct")
	openFolderSession(t, p)

	const read, unknown = "d1111111-1111-4111-8111-111111111111", "d2222222-2222-4222-8222-222222222222"
	p.h.Message(context.Background(), message(t, link.TypeSessionChangesRead, map[string]any{
		"commandId": read, "sessionId": sessionUnderTest, "scope": "uncommitted",
	}))
	p.h.Message(context.Background(), message(t, link.TypeSessionChangesRead, map[string]any{
		"commandId": unknown, "sessionId": "7d3e5a10-0000-4000-8000-000000000000", "scope": "base",
	}))

	answer := p.sent.waitFor(t, "session.changes", isSessionChanges(read)).(link.SessionChanges)
	if answer.SessionID != sessionUnderTest || answer.Scope != "uncommitted" {
		t.Fatalf("answered %+v", answer)
	}
	if encoded, _ := json.Marshal(answer); !strings.Contains(string(encoded), `"checkouts":[]`) {
		t.Fatalf("checkouts sent as %s, want []", encoded)
	}
	if failed := p.sent.waitFor(t, "command.failed", isCommandFailed(unknown)).(link.CommandFailed); failed.Code != sessionsdomain.ErrNotFound.Code {
		t.Fatalf("unknown session: code = %s, want %s", failed.Code, sessionsdomain.ErrNotFound.Code)
	}
}

// The hello says this runner reads a session's changes, so the control plane
// asks it for them; without the capability it is never asked.
func TestTheHelloOffersSessionChangesRead(t *testing.T) {
	if got := (&linkHandler{}).capabilities(); !slices.Contains(got, link.CapabilitySessionChangesRead) {
		t.Fatalf("capabilities = %v, missing %s", got, link.CapabilitySessionChangesRead)
	}
}

// A read's time runs from when it reached the runner, not from when it left
// the lane reads queue on: the control plane's wait started when it sent it.
// One whose time ran out in the queue is dropped, unread and unanswered,
// so a backlog drains instead of running git for readers that left. The
// regression: two slow reads, the second timing out at the API while the
// runner, its clock not yet started, read on regardless.
func TestAChangesReadWhoseTimeRanOutInTheQueueIsDropped(t *testing.T) {
	p := newPlacesHarness(t, t.TempDir(), "acct")
	openFolderSession(t, p)

	const stale, fresh = "e1111111-1111-4111-8111-111111111111", "e2222222-2222-4222-8222-222222222222"
	long := time.Now().Add(-sessionsapp.ChangesReadTime - time.Second)
	changesRoute(p).ChangesRead(context.Background(), long, link.SessionChangesRead{
		Type: link.TypeSessionChangesRead, CommandID: stale, SessionID: sessionUnderTest, Scope: "base",
	})
	changesRoute(p).ChangesRead(context.Background(), time.Now(), link.SessionChangesRead{
		Type: link.TypeSessionChangesRead, CommandID: fresh, SessionID: sessionUnderTest, Scope: "base",
	})
	p.sent.waitFor(t, "session.changes", isSessionChanges(fresh))

	p.sent.mu.Lock()
	defer p.sent.mu.Unlock()
	for _, m := range p.sent.sent {
		if isSessionChanges(stale)(m) || isCommandFailed(stale)(m) {
			t.Fatalf("a read past its time was answered: %+v", m)
		}
	}
}
