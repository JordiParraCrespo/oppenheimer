package claude

import (
	"encoding/json"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// chatLine is the part of a Claude Code transcript line the chat view
// reads.
type chatLine struct {
	Type             string `json:"type"`
	Subtype          string `json:"subtype"`
	UUID             string `json:"uuid"`
	Timestamp        string `json:"timestamp"`
	IsMeta           bool   `json:"isMeta"`
	IsSidechain      bool   `json:"isSidechain"`
	IsCompactSummary bool   `json:"isCompactSummary"`
	// TranscriptOnly marks a note Claude Code wrote without handing it to the
	// agent: a task its last process left unfinished, told on a resume.
	TranscriptOnly bool         `json:"queueTranscriptOnly"`
	Version        string       `json:"version"`
	Cwd            string       `json:"cwd"`
	Message        *chatMessage `json:"message"`
	Attachment     *attachment  `json:"attachment"`
	// Content is a `system` line's text: it carries no message.
	Content json.RawMessage `json:"content"`
}

// The `system` lines the chat shows, by subtype. Claude Code writes a recap of
// where the work stands once the person has been away from an idle session, and
// a slash command it answered itself, as two lines: the command and what it printed.
const (
	awaySummary  = "away_summary"
	localCommand = "local_command"
)

// A command's two lines start with its name and with the stream it printed on.
const (
	commandPrefix     = "<command-"
	localOutputPrefix = "<local-command-std"
)

type chatMessage struct {
	ID      string          `json:"id"`
	Role    string          `json:"role"`
	Model   string          `json:"model"`
	Content json.RawMessage `json:"content"`
	Usage   *chat.Usage     `json:"usage"`
}

// queuedCommand is the attachment Claude Code writes for a message it takes
// from its queue mid-turn, in place of a `user` line: what was sent while it
// worked is nowhere else in the transcript.
const queuedCommand = "queued_command"

// attachment is the part of an `attachment` line that says who queued a
// message, and the message, in the shape of a `user` line's content.
type attachment struct {
	Type   string          `json:"type"`
	Prompt json.RawMessage `json:"prompt"`
	IsMeta bool            `json:"isMeta"`
	Origin struct {
		Kind string `json:"kind"`
	} `json:"origin"`
}

// fromPerson is whether the person queued it: the CLI (a background task's
// end) and other agents queue messages too.
func (a attachment) fromPerson() bool {
	return a.Type == queuedCommand && a.Origin.Kind == "human" && !a.IsMeta
}

// systemMessage is what a `system` line says in the chat, and the type of the
// entry it makes: a command and its output are the `user` lines Claude Code
// writes for other commands, and a recap stays the CLI's own. None for any other.
func (in chatLine) systemMessage() (string, *chatMessage) {
	var text string
	if json.Unmarshal(in.Content, &text) != nil || text == "" {
		return in.Type, nil
	}
	switch {
	case in.Subtype == awaySummary:
		return in.Type, &chatMessage{Role: "system", Content: in.Content}
	case in.Subtype == localCommand && (strings.HasPrefix(text, commandPrefix) || strings.HasPrefix(text, localOutputPrefix)):
		return "user", &chatMessage{Role: "user", Content: in.Content}
	}
	return in.Type, nil
}

// readMessage reads a line that carries a message, the person's, the
// agent's or one of the CLI's own the chat shows (systemMessage), and reports
// none for any other. One the person sent while the agent worked reads as
// the `user` line it stands for.
func readMessage(line []byte) (chatLine, bool) {
	var in chatLine
	if json.Unmarshal(line, &in) != nil {
		return chatLine{}, false
	}
	if in.Type == "attachment" && in.Attachment != nil && in.Attachment.fromPerson() {
		in.Type = "user"
		in.Message = &chatMessage{Role: "user", Content: in.Attachment.Prompt}
	}
	if in.Type == "system" {
		in.Type, in.Message = in.systemMessage()
		return in, in.Message != nil
	}
	return in, in.Message != nil && (in.Type == "user" || in.Type == "assistant")
}

// entry is the line as an entry, with its message still to fill in.
func (in chatLine) entry() chat.Entry {
	out := chat.Entry{
		Type: in.Type, UUID: in.UUID, Timestamp: in.Timestamp,
		IsMeta: in.IsMeta, IsSidechain: in.IsSidechain, IsCompactSummary: in.IsCompactSummary,
		TranscriptOnly: in.TranscriptOnly,
		Message:        chat.Message{ID: in.Message.ID, Role: in.Message.Role, Model: in.Message.Model},
	}
	if in.Type == "system" {
		out.Subtype = in.Subtype
	}
	return out
}

// contentBlock is one content block, read loosely: each type uses a few of
// these fields.
type contentBlock struct {
	Type      string          `json:"type"`
	Text      string          `json:"text"`
	Thinking  string          `json:"thinking"`
	Signature string          `json:"signature"`
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Input     json.RawMessage `json:"input"`
	ToolUseID string          `json:"tool_use_id"`
	IsError   bool            `json:"is_error"`
	Content   json.RawMessage `json:"content"`
	Source    json.RawMessage `json:"source"`
}

// chatEntry turns one transcript line into a chat entry (`compactLine`). An
// image, pasted or in a tool's result, is sent as a preview the entry's bytes
// still have room for, under max, and only named when none fits.
func (Conversations) chatEntry(line []byte, max int) ([]byte, bool) {
	entry, blocks, ok := compactLine(line)
	if !ok {
		return nil, false
	}
	encoded, err := json.Marshal(entry)
	if err != nil {
		return nil, false
	}
	return chat.WithPreviews(entry, blocks, encoded, max), true
}

// namingTranscriber is chatEntry for a console that asks for each image: the
// entry says where it is (chat.NameImages) and no image is decoded.
type namingTranscriber struct {
	chat.LineByLine
	at int64
}

// LineAt implements chat.LinePlacer.
func (n *namingTranscriber) LineAt(at int64) { n.at = at }

// entry names the line's images where the names still have room under max;
// a message is sent without them rather than not at all.
func (n *namingTranscriber) entry(line []byte, max int) ([]byte, bool) {
	entry, blocks, ok := compactLine(line)
	if !ok {
		return nil, false
	}
	bare, err := json.Marshal(entry)
	if err != nil || len(blocks) == 0 {
		return bare, err == nil
	}
	chat.NameImages(blocks, n.at)
	if named, err := json.Marshal(entry); err == nil && len(named) <= max {
		return named, true
	}
	return bare, true
}

// NamingTranscriber implements chat.ImageNamer.
func (Conversations) NamingTranscriber() chat.Transcriber {
	n := &namingTranscriber{}
	n.LineByLine = n.entry
	return n
}

// LineImages implements chat.ImageNamer.
func (Conversations) LineImages(line []byte) []json.RawMessage {
	_, blocks, _ := compactLine(line)
	return chat.LineImages(blocks)
}

// compactLine reads one transcript line as a chat entry, or reports none for
// a line the chat does not show: the CLI's bookkeeping, a message with
// nothing left in it. An empty thinking block (the CLI keeps only its
// signature) is dropped, and long text is cut at a rune boundary with the
// block marked truncated. What the person sent also says the CLI's version and
// folder; a tool's result, which is most of a transcript's lines, does not.
// blocks is the entry's content when it is blocks,
// the same slice, so an image filled in there is in the entry.
func compactLine(line []byte) (entry chat.Entry, blocks []chat.Block, ok bool) {
	in, ok := readMessage(line)
	if !ok {
		return chat.Entry{}, nil, false
	}
	out := in.entry()
	if in.Type == "assistant" {
		out.Message.Usage = in.Message.Usage
	}
	isPrompt := in.Type == "user" && !in.IsSidechain
	var text string
	if json.Unmarshal(in.Message.Content, &text) == nil {
		cut, _ := chat.Truncate(text, chat.TextMax)
		out.Message.Content = cut
		if isPrompt {
			out.Version, out.Cwd = in.Version, in.Cwd
		}
		return out, nil, text != ""
	}
	var content []contentBlock
	if json.Unmarshal(in.Message.Content, &content) != nil {
		return chat.Entry{}, nil, false
	}
	kept := make([]chat.Block, 0, len(content))
	for _, block := range content {
		if compact, shown := compactBlock(block); shown {
			kept = append(kept, compact)
		}
	}
	out.Message.Content = kept
	if isPrompt && len(kept) > 0 && kept[0].Type != "tool_result" {
		out.Version, out.Cwd = in.Version, in.Cwd
	}
	return out, kept, len(kept) > 0
}

func compactBlock(block contentBlock) (chat.Block, bool) {
	switch block.Type {
	case "text":
		if block.Text == "" {
			return chat.Block{}, false
		}
		text, cut := chat.Truncate(block.Text, chat.TextMax)
		return chat.Block{Type: "text", Text: text, Truncated: cut}, true
	case "thinking":
		if block.Thinking == "" {
			return chat.Block{}, false
		}
		text, cut := chat.Truncate(block.Thinking, chat.ThinkingMax)
		return chat.Block{Type: "thinking", Thinking: text, Note: isNote(block.Signature), Truncated: cut}, true
	case "tool_use":
		var input any
		_ = json.Unmarshal(block.Input, &input)
		input, cut := chat.CompactValue(input, chat.ToolInputMax)
		return chat.Block{Type: "tool_use", ID: block.ID, Name: block.Name, Input: input, Truncated: cut}, true
	case "tool_result":
		text, cut := chat.Truncate(resultText(block.Content), chat.ToolResultMax)
		sources := resultImages(block.Content)
		var images []chat.Image
		if len(sources) > 0 {
			images = make([]chat.Image, len(sources))
		}
		return chat.Block{Type: "tool_result", ToolUseID: block.ToolUseID, IsError: block.IsError, Content: text, Truncated: cut, Images: images, Sources: sources}, true
	case "image":
		return chat.Block{Type: "image", Sources: []json.RawMessage{block.Source}}, true
	case "document":
		return chat.Block{Type: "document"}, true
	}
	return chat.Block{}, false
}

// resultText is a tool result's text: the string it is, or its text blocks
// joined, with an image in it named.
func resultText(raw json.RawMessage) string {
	var text string
	if json.Unmarshal(raw, &text) == nil {
		return text
	}
	var blocks []contentBlock
	if json.Unmarshal(raw, &blocks) != nil {
		return ""
	}
	joined := ""
	for _, block := range blocks {
		part := block.Text
		if block.Type == "image" {
			part = "[image]"
		}
		if part == "" {
			continue
		}
		if joined != "" {
			joined += "\n"
		}
		joined += part
	}
	return joined
}

// resultImages is the source of each image a tool's result carries, in
// order: none for a result that is text.
func resultImages(raw json.RawMessage) []json.RawMessage {
	var blocks []contentBlock
	if json.Unmarshal(raw, &blocks) != nil {
		return nil
	}
	var images []json.RawMessage
	for _, block := range blocks {
		if block.Type == "image" {
			images = append(images, block.Source)
		}
	}
	return images
}
