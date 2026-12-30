package claude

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

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// readLimit bounds how much of a transcript is read looking for the first
// message. It is near the top — a few bookkeeping lines come first — but a
// line can carry a pasted image, so the bound is generous.
const readLimit = 32 << 20

// Conversations reads Claude Code's transcripts under the contract in `chat`.
// Claude Code keeps one folder per working directory under `projects/` and, in
// it, one `<conversation>.jsonl`.
type Conversations struct {
	projects string
	// reported is the conversation a session's agent last said it is in, by
	// the session's id, or "" while it has said none.
	reported func(session string) string
	// paths remembers where each conversation's file was found.
	paths     *pathCache
	questions *questions
}

var (
	_ chat.Source         = Conversations{}
	_ chat.TurnCutter     = Conversations{}
	_ chat.ImageNamer     = Conversations{}
	_ chat.PageSource     = Conversations{}
	_ chat.StatusSource   = Conversations{}
	_ chat.HeldSource     = Conversations{}
	_ chat.SubagentSource = Conversations{}
	_ chat.UsageSource    = Conversations{}
	_ chat.CurrentReader  = Conversations{}
	_ chat.TeleportReader = Conversations{}
	_ chat.PromptReader   = Conversations{}
	_ chat.QuestionReader = Conversations{}
)

// New is the reader of the conversations under projects, Claude Code's
// `projects/` folder. reported says which one a session's agent moved to.
func New(projects string, reported func(session string) string) Conversations {
	return Conversations{
		projects: projects, reported: reported, paths: newPathCache(),
		questions: &questions{watches: map[string]*questionWatch{}},
	}
}

// pathCache is where conversations' files were last found, shared by
// every chat, status and session loop that asks. Looking for one lists every
// folder under `projects/`, one per worktree there ever was, and an open chat
// asks several times a second.
type pathCache struct {
	now func() time.Time

	mu    sync.Mutex
	found map[string]foundPath
}

type foundPath struct {
	path string
	at   time.Time
}

// foundPathTTL is how long a file still in its place is taken to be the
// conversation's: the time it may take to notice that Claude Code went on
// writing it in another folder.
const foundPathTTL = 10 * time.Second

func newPathCache() *pathCache {
	return &pathCache{now: time.Now, found: map[string]foundPath{}}
}

// known is where the conversation's file was found, while that is recent and
// the file is still there.
func (p *pathCache) known(conversation string) (string, bool) {
	p.mu.Lock()
	last, ok := p.found[conversation]
	p.mu.Unlock()
	if !ok || p.now().Sub(last.at) >= foundPathTTL {
		return "", false
	}
	if _, err := os.Stat(last.path); err != nil {
		return "", false
	}
	return last.path, true
}

// keep remembers where the conversation's file was found, or forgets it when
// there is none, which is looked for again at the next ask.
func (p *pathCache) keep(conversation, path string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if path == "" {
		delete(p.found, conversation)
		return
	}
	p.found[conversation] = foundPath{path: path, at: p.now()}
}

// FirstPrompt implements chat.PromptReader.
func (c Conversations) FirstPrompt(conversation string) (string, error) {
	path := c.path(conversation)
	if path == "" {
		return "", nil
	}
	return firstPromptIn(path)
}

// path finds the conversation by its own name: the folder is the working
// directory as Claude Code encodes it, which changes between its versions,
// so the file is taken from whichever folder it is in.
func (c Conversations) path(conversation string) string {
	if path, ok := c.paths.known(conversation); ok {
		return path
	}
	path := c.look(conversation)
	c.paths.keep(conversation, path)
	return path
}

func (c Conversations) look(conversation string) string {
	matches, err := filepath.Glob(filepath.Join(c.projects, "*", conversation+".jsonl"))
	if err != nil {
		return ""
	}
	return chat.Newest(matches)
}

// Teleported implements chat.TeleportReader: the newest conversation Claude Code wrote in dir's
// folder on or after since, by its own name, or "". The folder is dir as
// Claude Code encodes it, every character but a letter or a digit a dash; a
// version that encodes it otherwise finds nothing, and the session's chat
// stays empty as it was before the name was looked for.
func (c Conversations) Teleported(dir string, since time.Time) string {
	if dir == "" {
		return ""
	}
	matches, err := filepath.Glob(filepath.Join(c.projects, projectFolder(dir), "*.jsonl"))
	if err != nil {
		return ""
	}
	var recent []string
	for _, match := range matches {
		info, err := os.Stat(match)
		if err != nil || info.ModTime().Before(since) {
			continue
		}
		if chat.ConversationPattern.MatchString(strings.TrimSuffix(filepath.Base(match), ".jsonl")) {
			recent = append(recent, match)
		}
	}
	path := chat.Newest(recent)
	if path == "" {
		return ""
	}
	return strings.TrimSuffix(filepath.Base(path), ".jsonl")
}

// projectFolder is dir as Claude Code names its folder under
// `projects/`.
func projectFolder(dir string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' {
			return r
		}
		return '-'
	}, dir)
}

// promptLine is the part of one Claude Code transcript line this reads.
type promptLine struct {
	Type             string `json:"type"`
	IsMeta           bool   `json:"isMeta"`
	IsSidechain      bool   `json:"isSidechain"`
	IsCompactSummary bool   `json:"isCompactSummary"`
	Message          *struct {
		Role    string          `json:"role"`
		Content json.RawMessage `json:"content"`
	} `json:"message"`
}

// firstPromptIn is the first line of the transcript that a person typed.
// A line still being written (no newline yet) is left for the next read.
func firstPromptIn(path string) (string, error) {
	file, err := os.Open(path) //nolint:gosec // a conversation file found under Claude Code's own folder, its name checked by chat.ConversationPattern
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
		var entry promptLine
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
func (e promptLine) prompt() string {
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

// Finder implements chat.Source: the file of the conversation the session is
// in now (conversation), asked at each check, so the chat moves with the
// agent when it opens another.
func (c Conversations) Finder(session domain.Session) (func() string, bool) {
	if !chat.ConversationPattern.MatchString(session.Launch.Conversation) {
		return nil, false
	}
	return func() string { return c.path(c.conversation(session)) }, true
}

// Held implements chat.HeldSource: the file of the conversation the session
// holds, which Finder leaves as soon as the agent reports another.
func (c Conversations) Held(session domain.Session) string {
	if !chat.ConversationPattern.MatchString(session.Launch.Conversation) {
		return ""
	}
	return c.path(session.Launch.Conversation)
}

// conversation is the one rule for which conversation a Claude Code session
// is in now, read by its chat, its status and the session itself
// (CurrentConversation): the one its window-0 agent last reported
// (ReportedConversation), once Claude Code has written its transcript, and
// otherwise the one the session holds. A conversation `/clear` just opened
// has no transcript until the next message, and `claude --resume` refuses
// an id with none, so until then the session stays where it was. A session
// still looking for its teleported conversation has none.
func (c Conversations) conversation(session domain.Session) string {
	if session.Launch.Conversation == "" {
		return ""
	}
	if reported := c.reported(session.ID); reported != "" && c.path(reported) != "" {
		return reported
	}
	return session.Launch.Conversation
}

// StatusConversation implements chat.StatusSource.
func (c Conversations) StatusConversation(session domain.Session) string {
	return c.conversation(session)
}

// CurrentConversation implements chat.CurrentReader.
func (c Conversations) CurrentConversation(session domain.Session) string {
	return c.conversation(session)
}

// Transcriber implements chat.Source: each line of Claude Code's transcript
// is one entry, compacted (`entries.go`).
func (c Conversations) Transcriber() chat.Transcriber { return chat.LineByLine(c.chatEntry) }

// OpensTurn implements chat.TurnCutter: a line is where a turn starts when it is
// something the person typed (`prompt`), so the tail can be cut before it.
func (Conversations) OpensTurn(line []byte) bool {
	// Most lines are the agent's; only a user line is worth decoding.
	if !bytes.Contains(line, []byte(`"user"`)) {
		return false
	}
	var entry promptLine
	return json.Unmarshal(line, &entry) == nil && entry.prompt() != ""
}
