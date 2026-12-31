package antigravity

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Antigravity (`agy`) keeps each conversation under
// `~/.gemini/antigravity-cli/brain/<conversation-id>/.system_generated/logs/`
// as `transcript_full.jsonl` (and its truncated companion `transcript.jsonl`),
// one JSON step per line, appended as each step completes. The workspace to
// active-conversation map is kept in `cache/last_conversations.json` (used for
// both interactive conversations and `--prompt-interactive`, whose row in
// `conversation_summaries.db` carries an empty `workspace_uris` in agy 1.5.20),
// with `conversation_summaries.db` as a read-only fallback when
// `last_conversations.json` has no match yet.
//
// The transcript format is Antigravity's own and undocumented beyond its
// bundled skills; this reads the files of agy 1.5.20 and 1.6.4, both recorded.
// Tool calls appear on `PLANNER_RESPONSE` steps without explicit call IDs, and
// their results follow in order as subsequent `MODEL` steps (`GENERIC`,
// `VIEW_FILE`, `CODE_ACTION`, `RUN_COMMAND`, etc.), so the transcriber assigns
// synthetic IDs (`agy:<step>:<index>`) and pairs each result off a FIFO queue
// cleared on every `USER_INPUT` or new `PLANNER_RESPONSE`.
const (
	// summariesEvery bounds how often the SQLite summaries fallback is
	// queried when `last_conversations.json` does not match yet.
	summariesEvery = 2 * time.Second
	// lastConversationsMax bounds `cache/last_conversations.json` before reading.
	lastConversationsMax = 4 << 20
	// imageMax bounds one image file read for a chat preview.
	imageMax = 32 << 20
	// summariesMax bounds how many recent summaries the fallback inspects.
	summariesMax = 50
	// stopQuiet is how long the transcript stays still in the middle of a
	// turn before its summary is asked whether agy stopped.
	stopQuiet = 2 * time.Second
	// idleStatus is the run status agy's summary row holds while it waits for the person.
	idleStatus = "CASCADE_RUN_STATUS_IDLE"
)

// Conversations reads Antigravity conversations under `~/.gemini/antigravity-cli`.
type Conversations struct {
	// Home is agy's data folder, `~/.gemini/antigravity-cli`.
	Home string
}

var (
	_ chat.Source     = Conversations{}
	_ chat.TurnCutter = Conversations{}
	_ chat.PageSource = Conversations{}
)

func (a Conversations) Finder(session domain.Session) (func() string, bool) {
	cwd := session.Cwd()
	if cwd == "" || a.Home == "" {
		return nil, false
	}
	scan := &search{
		home:  a.Home,
		dirs:  chat.SameDirectory(cwd),
		since: session.Created,
	}
	return scan.find, true
}

func (a Conversations) Transcriber() chat.Transcriber {
	return &reading{home: a.Home}
}

// OpensTurn implements chat.TurnCutter: a prompt clears what the turn before
// it left waiting.
func (Conversations) OpensTurn(line, _ []byte) bool {
	if !bytes.Contains(line, []byte(`"USER_INPUT"`)) {
		return false
	}
	var step record
	return json.Unmarshal(line, &step) == nil && step.typed()
}

// PageTranscriber implements chat.PageSource: a page says each request
// that failed, where the chat view waits for the last. One with no line in
// the transcript is said once the next prompt is there.
func (a Conversations) PageTranscriber() chat.Transcriber {
	return &reading{home: a.Home, paged: true}
}

type search struct {
	home    string
	dirs    map[string]bool
	since   time.Time
	dbAt    time.Time
	dbFound string
}

func (s *search) find() string {
	if path := lastConversation(s.home, s.dirs, s.since); path != "" {
		return path
	}
	if !s.dbAt.IsZero() && time.Since(s.dbAt) < summariesEvery {
		return s.dbFound
	}
	s.dbAt = time.Now()
	s.dbFound = summaryConversation(s.home, s.dirs, s.since)
	return s.dbFound
}

// newest selects the newest valid Antigravity transcript written at
// or after since across candidate conversation IDs, breaking ties by path.
type newest struct {
	home  string
	since time.Time
	path  string
	at    time.Time
}

func (p *newest) consider(id string) {
	candidate, mod, ok := transcriptFile(p.home, id, p.since)
	if !ok {
		return
	}
	if p.path == "" || mod.After(p.at) || (mod.Equal(p.at) && candidate < p.path) {
		p.path, p.at = candidate, mod
	}
}

// lastConversation reads `cache/last_conversations.json` (`cwd -> id`) and
// returns the newest matching transcript written at or after since, or "".
func lastConversation(home string, dirs map[string]bool, since time.Time) string {
	path := filepath.Join(home, "cache", "last_conversations.json")
	raw, ok := readBoundedFile(path, lastConversationsMax)
	if !ok {
		return ""
	}
	var mapping map[string]string
	if json.Unmarshal(raw, &mapping) != nil {
		return ""
	}
	pick := newest{home: home, since: since}
	for dir, id := range mapping {
		if matchesDir(dir, dirs) {
			pick.consider(id)
		}
	}
	return pick.path
}

func matchesDir(dir string, dirs map[string]bool) bool {
	if dirs[filepath.Clean(dir)] {
		return true
	}
	if resolved, err := filepath.EvalSymlinks(dir); err == nil && dirs[resolved] {
		return true
	}
	return false
}

// transcriptFile returns the conversation's transcript path (preferring
// `transcript_full.jsonl`, falling back to `transcript.jsonl`) when it exists
// as a regular file written at or after since.
func transcriptFile(home, id string, since time.Time) (string, time.Time, bool) {
	if !chat.ConversationPattern.MatchString(id) {
		return "", time.Time{}, false
	}
	logsDir := filepath.Join(home, "brain", id, ".system_generated", "logs")
	for _, name := range []string{"transcript_full.jsonl", "transcript.jsonl"} {
		path := filepath.Join(logsDir, name)
		info, err := os.Stat(path)
		if err != nil || !info.Mode().IsRegular() || info.ModTime().Before(since) {
			continue
		}
		return path, info.ModTime(), true
	}
	return "", time.Time{}, false
}
