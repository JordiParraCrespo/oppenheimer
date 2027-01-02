package chat

import (
	"bytes"
	"encoding/json"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/wiretext"
)

// The cuts an entry's blocks take. A chat view shows what the agent said and
// did; the full text of a file it read or wrote stays on the host, where the
// terminal and the worktree already show it.
const (
	TextMax       = 24 << 10
	ThinkingMax   = 8 << 10
	ToolInputMax  = 6 << 10
	ToolResultMax = 4 << 10
)

// Entry is what the runner sends for one transcript line: the same names
// as Claude Code's own, so the console reads one shape, with everything the
// view does not draw left out.
type Entry struct {
	Type string `json:"type"`
	// Subtype says what a `system` entry is (Claude Code's `away_summary`);
	// none for a message.
	Subtype          string `json:"subtype,omitempty"`
	UUID             string `json:"uuid,omitempty"`
	Timestamp        string `json:"timestamp,omitempty"`
	IsMeta           bool   `json:"isMeta,omitempty"`
	IsSidechain      bool   `json:"isSidechain,omitempty"`
	IsCompactSummary bool   `json:"isCompactSummary,omitempty"`
	// TranscriptOnly marks a note the CLI wrote without handing it to the
	// agent, which starts no turn (Claude Code's own name for it).
	TranscriptOnly bool `json:"queueTranscriptOnly,omitempty"`
	// AgentID is the subagent whose conversation the line is, with
	// IsSidechain (SubagentEntryType); none for the session's own.
	AgentID string `json:"agentId,omitempty"`
	// Version and Cwd are the CLI's version and the folder it ran in, on what
	// the person sent: the console heads the chat with the first ones, as the
	// CLI heads its terminal.
	Version string  `json:"version,omitempty"`
	Cwd     string  `json:"cwd,omitempty"`
	Message Message `json:"message"`
}

// Message is an entry's message; Content is a string or its blocks.
type Message struct {
	ID      string `json:"id,omitempty"`
	Role    string `json:"role"`
	Model   string `json:"model,omitempty"`
	Content any    `json:"content"`
	Usage   *Usage `json:"usage,omitempty"`
}

// Block is one content block of a message: which fields it has goes with
// its type.
type Block struct {
	Type     string `json:"type"`
	Text     string `json:"text,omitempty"`
	Thinking string `json:"thinking,omitempty"`
	// Note is whether a thinking block is what the agent told the person
	// between two calls, summed up by its API, rather than its reasoning.
	Note      bool   `json:"note,omitempty"`
	ID        string `json:"id,omitempty"`
	Name      string `json:"name,omitempty"`
	Input     any    `json:"input,omitempty"`
	ToolUseID string `json:"tool_use_id,omitempty"`
	IsError   bool   `json:"is_error,omitempty"`
	Content   string `json:"content,omitempty"`
	Truncated bool   `json:"truncated,omitempty"`
	// Source is an image's preview (PreviewImage); none when it did not fit.
	Source *ImageSource `json:"source,omitempty"`
	// Ref names an image left for the console to ask for (NameImages); none
	// with a Source.
	Ref *ImageRef `json:"ref,omitempty"`
	// Images are the images a tool's result carried, in order, each with
	// its preview when it fit (a screenshot the agent read).
	Images []Image `json:"images,omitempty"`
	// Sources are the transcript's own sources of the images the block
	// carries, one per slot (Slots), never sent.
	Sources []json.RawMessage `json:"-"`
}

// Slots are where the previews of the block's images go, in the order of
// its Sources: an image block's own source, or each of a tool result's.
func (b *Block) Slots() []**ImageSource {
	if b.Type == "image" {
		return []**ImageSource{&b.Source}
	}
	slots := make([]**ImageSource, len(b.Images))
	for i := range b.Images {
		slots[i] = &b.Images[i].Source
	}
	return slots
}

// Image is one image of a tool's result: its preview, or where it is.
type Image struct {
	Source *ImageSource `json:"source,omitempty"`
	Ref    *ImageRef    `json:"ref,omitempty"`
}

// Usage is the tokens an assistant message was sent and wrote, in
// Claude Code's own names: what the context held when the agent answered,
// which the console reads as how full it is. Only the counts are kept.
type Usage struct {
	InputTokens              int64 `json:"input_tokens"`
	CacheCreationInputTokens int64 `json:"cache_creation_input_tokens,omitempty"`
	CacheReadInputTokens     int64 `json:"cache_read_input_tokens,omitempty"`
	OutputTokens             int64 `json:"output_tokens"`
}

// UserEntry is one user line of the chat's transcript, none with no blocks.
func UserEntry(id, at string, blocks []Block) [][]byte {
	if len(blocks) == 0 {
		return nil
	}
	return Encode(Entry{Type: "user", UUID: id, Timestamp: at, Message: Message{Role: "user", Content: blocks}})
}

// PromptEntry is UserEntry for a message the person sent, each of its images
// with its preview when it fits under max.
func PromptEntry(id, at string, blocks []Block, max int) [][]byte {
	out := UserEntry(id, at, blocks)
	if len(out) == 0 {
		return out
	}
	entry := Entry{Type: "user", UUID: id, Timestamp: at, Message: Message{Role: "user", Content: blocks}}
	return [][]byte{WithPreviews(entry, blocks, out[0], max)}
}

// Encode is entry as the one entry a line stands for.
func Encode(entry Entry) [][]byte {
	encoded, err := json.Marshal(entry)
	if err != nil {
		return nil
	}
	return [][]byte{encoded}
}

// CompactValue cuts every string in a tool's input to max bytes, which keeps
// a short command whole and a file the tool wrote to its head.
func CompactValue(value any, max int) (any, bool) {
	switch v := value.(type) {
	case string:
		return Truncate(v, max)
	case []any:
		cut := false
		for i, item := range v {
			var c bool
			v[i], c = CompactValue(item, max)
			cut = cut || c
		}
		return v, cut
	case map[string]any:
		cut := false
		for key, item := range v {
			var c bool
			v[key], c = CompactValue(item, max)
			cut = cut || c
		}
		return v, cut
	}
	return value, false
}

// Truncate cuts s to at most max bytes without splitting a rune, and says
// whether it cut anything.
func Truncate(s string, max int) (string, bool) {
	fit := wiretext.FitBytes(s, max)
	return fit, len(fit) < len(s)
}

// StatusEntryType names the chat entry the runner adds beside a Claude Code
// conversation's own: the figures the CLI hands its status line — how full
// the context is, and how much of the plan's 5-hour and weekly limits the
// account has used. The transcript has neither, and these are the CLI's own
// numbers, read from it on this host: no credential is read and nothing is
// asked of Anthropic.
const StatusEntryType = "oppenheimer.status"

// IsStatus is whether an encoded entry is a status.
func IsStatus(entry []byte) bool {
	var kind struct {
		Type string `json:"type"`
	}
	return bytes.Contains(entry, []byte(StatusEntryType)) && json.Unmarshal(entry, &kind) == nil && kind.Type == StatusEntryType
}

// Interrupted is the line the chat reads as a turn the person stopped.
const Interrupted = "[Request interrupted by user]"
