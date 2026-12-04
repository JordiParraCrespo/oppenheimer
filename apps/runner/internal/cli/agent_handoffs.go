package cli

import (
	"fmt"
	"os"
	"path/filepath"
)

// agentHandoffs keeps the files a missing agent's window writes as it starts
// its agent, one per window, in the runner's run directory
// (sessionsapp.AgentHandoffs).
type agentHandoffs struct{ dir string }

func (h agentHandoffs) path(session string, window int) string {
	return filepath.Join(h.dir, fmt.Sprintf("%s.%d", filepath.Base(session), window))
}

// Marker clears what an earlier launch of the window left, and makes sure
// the window can write there.
func (h agentHandoffs) Marker(session string, window int) string {
	if err := os.MkdirAll(h.dir, 0o700); err != nil {
		return ""
	}
	path := h.path(session, window)
	_ = os.Remove(path)
	return path
}

// Started reads the window's file once: a window is handed off for good.
func (h agentHandoffs) Started(session string, window int) bool {
	return os.Remove(h.path(session, window)) == nil
}
