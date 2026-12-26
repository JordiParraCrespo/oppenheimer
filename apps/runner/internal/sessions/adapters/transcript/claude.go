package transcript

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// readLimit bounds how much of a transcript is read looking for the first
// message. It is near the top — a few bookkeeping lines come first — but a
// line can carry a pasted image, so the bound is generous.
const readLimit = 32 << 20

// claudeReader reads Claude Code's transcripts. Claude Code keeps one folder
// per working directory under `projects/` and, in it, one
// `<conversation>.jsonl`.
type claudeReader struct {
	projects string
	// statusDir is where the runner's status line keeps the conversation
	// each session's agent is in now (conversation); empty reads
	// each session's launch conversation only.
	statusDir string
	// paths remembers where each conversation's file was found; nil looks
	// for it every time.
	paths *claudePaths
}

// claudePaths is where conversations' files were last found, shared by
// every chat, status and session loop that asks. Looking for one lists every
// folder under `projects/`, one per worktree there ever was, and an open chat
// asks several times a second.
type claudePaths struct {
	now func() time.Time

	mu    sync.Mutex
	found map[string]claudePath
}

type claudePath struct {
	path string
	at   time.Time
}

// claudePathTTL is how long a file still in its place is taken to be the
// conversation's: the time it may take to notice that Claude Code went on
// writing it in another folder.
const claudePathTTL = 10 * time.Second

func newClaudePaths() *claudePaths {
	return &claudePaths{now: time.Now, found: map[string]claudePath{}}
}

// known is where the conversation's file was found, while that is recent and
// the file is still there.
func (p *claudePaths) known(conversation string) (string, bool) {
	p.mu.Lock()
	last, ok := p.found[conversation]
	p.mu.Unlock()
	if !ok || p.now().Sub(last.at) >= claudePathTTL {
		return "", false
	}
	if _, err := os.Stat(last.path); err != nil {
		return "", false
	}
	return last.path, true
}

// keep remembers where the conversation's file was found, or forgets it when
// there is none, which is looked for again at the next ask.
func (p *claudePaths) keep(conversation, path string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if path == "" {
		delete(p.found, conversation)
		return
	}
	p.found[conversation] = claudePath{path: path, at: p.now()}
}

func (c claudeReader) firstPrompt(conversation string) (string, error) {
	path := c.path(conversation)
	if path == "" {
		return "", nil
	}
	return firstClaudePrompt(path)
}

// path finds the conversation by its own name: the folder is the working
// directory as Claude Code encodes it, which changes between its versions,
// so the file is taken from whichever folder it is in.
func (c claudeReader) path(conversation string) string {
	if c.paths == nil {
		return c.look(conversation)
	}
	if path, ok := c.paths.known(conversation); ok {
		return path
	}
	path := c.look(conversation)
	c.paths.keep(conversation, path)
	return path
}

func (c claudeReader) look(conversation string) string {
	matches, err := filepath.Glob(filepath.Join(c.projects, "*", conversation+".jsonl"))
	if err != nil {
		return ""
	}
	return newest(matches)
}

// conversationIn is the newest conversation Claude Code wrote in dir's
// folder on or after since, by its own name, or "". The folder is dir as
// Claude Code encodes it, every character but a letter or a digit a dash; a
// version that encodes it otherwise finds nothing, and the session's chat
// stays empty as it was before the name was looked for.
func (c claudeReader) conversationIn(dir string, since time.Time) string {
	if dir == "" {
		return ""
	}
	matches, err := filepath.Glob(filepath.Join(c.projects, claudeProjectFolder(dir), "*.jsonl"))
	if err != nil {
		return ""
	}
	var recent []string
	for _, match := range matches {
		info, err := os.Stat(match)
		if err != nil || info.ModTime().Before(since) {
			continue
		}
		if conversationPattern.MatchString(strings.TrimSuffix(filepath.Base(match), ".jsonl")) {
			recent = append(recent, match)
		}
	}
	path := newest(recent)
	if path == "" {
		return ""
	}
	return strings.TrimSuffix(filepath.Base(path), ".jsonl")
}

// claudeProjectFolder is dir as Claude Code names its folder under
// `projects/`.
func claudeProjectFolder(dir string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' {
			return r
		}
		return '-'
	}, dir)
}

// newest is the most recently written of paths, so a conversation found in
// two folders (a version that encodes the folder differently) is read from
// the one the CLI is writing, whatever order the glob listed them in. "" when
// none can be read.
func newest(paths []string) string {
	var path string
	var at int64
	for _, candidate := range paths {
		info, err := os.Stat(candidate)
		if err != nil {
			continue
		}
		if modified := info.ModTime().UnixNano(); path == "" || modified > at || (modified == at && candidate < path) {
			path, at = candidate, modified
		}
	}
	return path
}

// claudeEntry is the part of one Claude Code transcript line this reads.
type claudeEntry struct {
	Type             string `json:"type"`
	IsMeta           bool   `json:"isMeta"`
	IsSidechain      bool   `json:"isSidechain"`
	IsCompactSummary bool   `json:"isCompactSummary"`
	Message          *struct {
		Role    string          `json:"role"`
		Content json.RawMessage `json:"content"`
	} `json:"message"`
}

// firstClaudePrompt is the first line of the transcript that a person typed.
// A line still being written (no newline yet) is left for the next read.
func firstClaudePrompt(path string) (string, error) {
	file, err := os.Open(path) //nolint:gosec // a conversation file found under Claude Code's own folder, its name checked by conversationPattern
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return "", nil
		}
		return "", err
	}
	defer func() { _ = file.Close() }()
	lines := bufio.NewReader(io.LimitReader(file, readLimit))
	for {
		line, err := lines.ReadBytes('\n')
		if err != nil {
			if errors.Is(err, io.EOF) {
				return "", nil
			}
			return "", err
		}
		var entry claudeEntry
		if json.Unmarshal(line, &entry) != nil {
			continue
		}
		if text := entry.prompt(); text != "" {
			return text, nil
		}
	}
}

// prompt is what the person typed on this line, or "" for every line that is
// something else: the CLI's bookkeeping, a tool's result, a subagent's
// conversation, a compaction summary.
func (e claudeEntry) prompt() string {
	if e.Type != "user" || e.IsMeta || e.IsSidechain || e.IsCompactSummary || e.Message == nil || e.Message.Role != "user" {
		return ""
	}
	text, ok := contentText(e.Message.Content)
	if !ok {
		return ""
	}
	return typedText(strings.TrimSpace(text))
}

// contentText is a message's text: the string it is, or its text blocks
// joined. A message carrying a tool's result is the agent's turn, not the
// person's, and is not one.
func contentText(raw json.RawMessage) (string, bool) {
	var text string
	if json.Unmarshal(raw, &text) == nil {
		return text, true
	}
	var blocks []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if json.Unmarshal(raw, &blocks) != nil {
		return "", false
	}
	var parts []string
	for _, block := range blocks {
		switch block.Type {
		case "tool_result":
			return "", false
		case "text":
			parts = append(parts, block.Text)
		}
	}
	return strings.Join(parts, "\n"), true
}

var (
	commandName = regexp.MustCompile(`<command-name>([^<]*)</command-name>`)
	commandArgs = regexp.MustCompile(`(?s)<command-args>(.*?)</command-args>`)
	// A system reminder the CLI puts before the person's words on the same
	// line, as a text block of its own or in the same string.
	leadingReminders = regexp.MustCompile(`^(?s:\s*<system-reminder>.*?</system-reminder>)+`)
	// The tags Claude Code wraps around text pasted into the prompt; the
	// words inside are the person's.
	pastedContent = regexp.MustCompile(`</?pasted_content(?:\s[^>]*)?>`)
)

// systemReminderClose ends a system reminder.
const systemReminderClose = "</system-reminder>"

// typedText is a message as the person typed it. Claude Code writes a slash
// command as tags around its name and arguments, which reads as
// `/name arguments`; a command typed with none, a shell escape and the
// CLI's own notes (a background task's end among them) say nothing about the task, and are skipped.
// System reminders before or after the words go, and pasted text reads
// without its tags. The line is told apart before the tags come off, so a
// paste that starts like one of the CLI's lines stays the person's.
func typedText(text string) string {
	text = strings.TrimSpace(withoutTrailingReminders(leadingReminders.ReplaceAllString(text, "")))
	return strings.TrimSpace(pastedContent.ReplaceAllString(classifiedText(text), ""))
}

// withoutTrailingReminders cuts the system reminders that end the text, one
// at a time from the end, so a reminder quoted inside a paste stays.
func withoutTrailingReminders(text string) string {
	for {
		trimmed := strings.TrimRightFunc(text, unicode.IsSpace)
		if !strings.HasSuffix(trimmed, systemReminderClose) {
			return text
		}
		open := strings.LastIndex(trimmed, "<system-reminder>")
		if open < 0 {
			return text
		}
		text = trimmed[:open]
	}
}

func classifiedText(text string) string {
	switch {
	case text == "",
		strings.HasPrefix(text, "Caveat:"),
		strings.HasPrefix(text, "[Request interrupted"),
		strings.HasPrefix(text, "<local-command-"),
		strings.HasPrefix(text, "<task-notification>"),
		strings.HasPrefix(text, "<system-reminder>"),
		strings.HasPrefix(text, "<bash-"):
		return ""
	case strings.HasPrefix(text, "<command-"):
		args := commandArgs.FindStringSubmatch(text)
		if args == nil || strings.TrimSpace(args[1]) == "" {
			return ""
		}
		if name := commandName.FindStringSubmatch(text); name != nil && strings.TrimSpace(name[1]) != "" {
			return strings.TrimSpace(name[1]) + " " + strings.TrimSpace(args[1])
		}
		return strings.TrimSpace(args[1])
	}
	return text
}

// finder implements chatSource: the file of the conversation the session is
// in now (conversation), asked at each check, so the chat moves with the
// agent when it opens another.
func (c claudeReader) finder(session domain.Session) (func() string, bool) {
	if !conversationPattern.MatchString(session.Launch.Conversation) {
		return nil, false
	}
	return func() string { return c.path(c.conversation(session)) }, true
}

// held implements heldSource: the file of the conversation the session
// holds, which the finder leaves as soon as the agent reports another.
func (c claudeReader) held(session domain.Session) string {
	if !conversationPattern.MatchString(session.Launch.Conversation) {
		return ""
	}
	return c.path(session.Launch.Conversation)
}

// conversation is the one rule for which conversation a Claude Code session
// is in now, read by its chat, its status and the session itself
// (Reader.CurrentConversation): the one its window-0 agent last reported
// (ReportedConversation), once Claude Code has written its transcript, and
// otherwise the one the session holds. A conversation `/clear` just opened
// has no transcript until the next message, and `claude --resume` refuses
// an id with none, so until then the session stays where it was. A session
// still looking for its teleported conversation has none.
func (c claudeReader) conversation(session domain.Session) string {
	if session.Launch.Conversation == "" {
		return ""
	}
	if reported := ReportedConversation(c.statusDir, session.ID); reported != "" && c.path(reported) != "" {
		return reported
	}
	return session.Launch.Conversation
}

// transcriber implements chatSource: each line of Claude Code's transcript
// is one entry, compacted (claude_chat.go).
func (c claudeReader) transcriber() chatTranscriber { return lineByLine(c.chatEntry) }

// opensTurn implements turnCutter: a line is where a turn starts when it is
// something the person typed (`prompt`), so the tail can be cut before it.
func (claudeReader) opensTurn(line []byte) bool {
	// Most lines are the agent's; only a user line is worth decoding.
	if !bytes.Contains(line, []byte(`"user"`)) {
		return false
	}
	var entry claudeEntry
	return json.Unmarshal(line, &entry) == nil && entry.prompt() != ""
}
