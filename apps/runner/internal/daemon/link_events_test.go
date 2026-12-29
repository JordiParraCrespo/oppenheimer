package daemon

import (
	"context"
	"encoding/json"
	"sync"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// sentEvents is a link that takes every batch and keeps what it said.
type sentEvents struct {
	mu     sync.Mutex
	events []sentEvent
}

type sentEvent struct {
	session, kind string
	payload       map[string]any
}

func (s *sentEvents) Send(message any) error {
	batch, ok := message.(link.EventsAppend)
	if !ok {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, event := range batch.Events {
		var payload map[string]any
		_ = json.Unmarshal([]byte(event.Payload), &payload)
		s.events = append(s.events, sentEvent{session: batch.SessionID, kind: event.Kind, payload: payload})
	}
	return nil
}

// SendFrame takes a terminal frame and keeps nothing of it: no cloud session
// has a terminal.
func (s *sentEvents) SendFrame(context.Context, uint32, []byte) error { return nil }

// take answers what was sent since the last take.
func (s *sentEvents) take() []sentEvent {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := s.events
	s.events = nil
	return out
}
func kinds(events []sentEvent) []string {
	out := []string{}
	for _, event := range events {
		if event.kind != link.SessionStepKind {
			out = append(out, event.kind+":"+stateOf(event))
		}
	}
	return out
}

func stateOf(event sentEvent) string {
	if state, ok := event.payload["state"].(string); ok {
		return state
	}
	if id, ok := event.payload["agentSessionId"].(string); ok {
		return id
	}
	return ""
}
