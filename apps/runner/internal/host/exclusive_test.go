package host

import (
	"context"
	"errors"
	"testing"
)

// An agent CLI's files change only while this host holds it: a change that
// skipped the lock would land under a session starting the same CLI, which
// then runs half of one version.
func TestAnAgentChangesOnlyWhileItIsHeld(t *testing.T) {
	busy := errors.New("a session is starting it")
	var held []string
	refused := exclusive{hold: func(_ context.Context, tool string, _ func() error) error {
		held = append(held, tool)
		return busy
	}}
	if err := refused.Install(t.Context(), "opencode", "exit 0"); !errors.Is(err, busy) {
		t.Errorf("installed without the lock: %v", err)
	}
	if err := refused.Update(t.Context(), "codex", "/bin/true", nil, nil); !errors.Is(err, busy) {
		t.Errorf("updated without the lock: %v", err)
	}
	if len(held) != 2 || held[0] != "opencode" || held[1] != "codex" {
		t.Errorf("held %v, want each tool by its own name", held)
	}
}
