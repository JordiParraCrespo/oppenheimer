package sessions

import (
	"errors"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// What an agent leaves for its session's chat, from the runner's own commands:
// each is written beside the transcript, which the chat reads them with.

// Shared is a file an agent shared; Visual one it drew.
type (
	Shared = transcript.Shared
	Visual = transcript.VisualEntry
	Status = transcript.Status
)

// VisualMax bounds a visual's spec, in bytes of its JSON.
const VisualMax = transcript.VisualSpecMax

// ShareFile keeps a copy of the file at path for the session's chat, in the
// sessions' files folder.
func ShareFile(filesDir, sessionID, path, caption string, now time.Time) (Shared, error) {
	shared, err := transcript.SaveShared(filesDir, sessionID, path, caption, now)
	if errors.Is(err, transcript.ErrSharedNotFile) || errors.Is(err, transcript.ErrSharedRead) {
		return shared, domain.ErrShare.WithDetail("%s: %v", path, err)
	}
	return shared, err
}

// ReadShared is a file the session shared, by its id.
func ReadShared(filesDir, sessionID, id string) (Shared, error) {
	shared, err := transcript.ReadShared(filesDir, sessionID, id)
	if errors.Is(err, transcript.ErrSharedMissing) {
		return shared, domain.ErrSharedFileNotFound.WithDetail("no shared file %q in session %q", id, sessionID)
	}
	return shared, err
}

// CheckVisual is each fault in a visual's spec, by its path; none is a spec
// SaveVisual takes.
func CheckVisual(spec []byte) []string { return transcript.CheckVisual(spec) }

// SaveVisual keeps a visual for the session's chat.
func SaveVisual(filesDir, sessionID string, spec []byte, now time.Time) (Visual, error) {
	return transcript.SaveVisual(filesDir, sessionID, spec, now)
}

// SaveStatus keeps what Claude Code handed its status line, for the
// conversation it names and, when session is not "", as that session's.
func SaveStatus(statusDir string, payload []byte, session string) (Status, error) {
	return transcript.SaveStatus(statusDir, payload, session)
}
