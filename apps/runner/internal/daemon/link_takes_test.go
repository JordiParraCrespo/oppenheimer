package daemon

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

func failures(p *placesHarness) []link.CommandFailed {
	p.sent.mu.Lock()
	defer p.sent.mu.Unlock()
	var out []link.CommandFailed
	for _, m := range p.sent.sent {
		if failed, ok := m.(link.CommandFailed); ok {
			out = append(out, failed)
		}
	}
	return out
}

// What breaks this: a command this runner is too old for, or one whose body
// does not read, dropped in silence, so the console waits out its timeout
// instead of saying what went wrong.
func TestACommandNobodyTakesIsAnsweredAsFailed(t *testing.T) {
	for name, msg := range map[string]link.Message{
		"unknown":                            {Type: "host.future", Raw: json.RawMessage(`{"commandId":"c-1"}`)},
		"names a session that does not read": {Type: link.TypeSessionStop, Raw: json.RawMessage(`{"commandId":"c-1","sessionId":7}`)},
		"does not read":                      {Type: link.TypeSessionStop, Raw: json.RawMessage(`{"commandId":"c-1","sessionId":"s-1","type":7}`)},
		"a route's body":                     {Type: link.TypeHostExec, Raw: json.RawMessage(`{"commandId":"c-1","argv":7}`)},
	} {
		t.Run(name, func(t *testing.T) {
			p := newPlacesHarness(t, t.TempDir(), "acct")
			p.h.Message(context.Background(), msg)
			got := failures(p)
			if len(got) != 1 || got[0].CommandID != "c-1" || !strings.Contains(got[0].Detail, msg.Type) {
				t.Fatalf("answered %+v", got)
			}
		})
	}
}

// What breaks this: a failure answered with a failure, which two ends that
// disagree on its shape would send each other for ever; a bot's tool answer
// that does not read answered under its turn, which ends the turn; or a message that
// carries no command answered under an empty one, which the API refuses.
func TestWhatIsNoCommandIsNeverAnswered(t *testing.T) {
	p := newPlacesHarness(t, t.TempDir(), "acct")
	p.h.Message(context.Background(), link.Message{
		Type: link.TypeCommandFailed, Raw: json.RawMessage(`{"commandId":"c-1","code":7}`),
	})
	p.h.Message(context.Background(), link.Message{
		Type: link.TypeBotToolResult, Raw: json.RawMessage(`{"commandId":"the running turn's","requestId":7}`),
	})
	p.h.Message(context.Background(), link.Message{Type: "hint.future", Raw: json.RawMessage(`{}`)})
	if got := failures(p); len(got) != 0 {
		t.Fatalf("answered %+v", got)
	}
}
