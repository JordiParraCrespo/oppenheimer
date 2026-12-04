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

// Started says whether the window has written its file. The file stays until
// the window's next launch clears it (Marker): a read that took it away
// would lose the handoff to any write of an older snapshot of the session
// that still marks the window as waiting.
func (h agentHandoffs) Started(session string, window int) bool {
	_, err := os.Stat(h.path(session, window))
	return err == nil
}

// Forget removes the files of every window of a session that has ended, so
// none outlives it.
func (h agentHandoffs) Forget(session string) {
	paths, _ := filepath.Glob(filepath.Join(h.dir, filepath.Base(session)+".*"))
	for _, path := range paths {
		_ = os.Remove(path)
	}
}
