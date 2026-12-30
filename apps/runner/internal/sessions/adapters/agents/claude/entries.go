package claude

import (
	"encoding/json"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// chatLine is the part of a Claude Code transcript line the chat view
// reads.
type chatLine struct {
	Type             string `json:"type"`
	UUID             string `json:"uuid"`
	Timestamp        string `json:"timestamp"`
	IsMeta           bool   `json:"isMeta"`
	IsSidechain      bool   `json:"isSidechain"`
	IsCompactSummary bool   `json:"isCompactSummary"`
	Version          string `json:"version"`
	Cwd              string `json:"cwd"`
	Message          *struct {
		ID      string          `json:"id"`
		Role    string          `json:"role"`
		Model   string          `json:"model"`
		Content json.RawMessage `json:"content"`
		Usage   *chat.Usage     `json:"usage"`
	} `json:"message"`
}

// contentBlock is one content block, read loosely: each type uses a few of
// these fields.
type contentBlock struct {
	Type      string          `json:"type"`
	Text      string          `json:"text"`
	Thinking  string          `json:"thinking"`
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Input     json.RawMessage `json:"input"`
	ToolUseID string          `json:"tool_use_id"`
	IsError   bool            `json:"is_error"`
	Content   json.RawMessage `json:"content"`
	Source    json.RawMessage `json:"source"`
}

// chatEntry turns one transcript line into a chat entry, or reports none
// for a line the chat does not show: the CLI's bookkeeping, a message with
// nothing left in it. An empty thinking block (the CLI keeps only its
// signature) is dropped, and long text is cut at a rune boundary with the
// block marked truncated. An image, pasted or in a tool's result, is sent as
// a preview the entry's bytes still have room for, under max, and only named
// when none fits. What the person sent also says the CLI's version and folder;
// a tool's result, which is most of a transcript's lines, does not.
func (Conversations) chatEntry(line []byte, max int) ([]byte, bool) {
	var in chatLine
	if json.Unmarshal(line, &in) != nil || in.Message == nil {
		return nil, false
	}
	if in.Type != "user" && in.Type != "assistant" {
		return nil, false
	}
	out := chat.Entry{
		Type: in.Type, UUID: in.UUID, Timestamp: in.Timestamp,
		IsMeta: in.IsMeta, IsSidechain: in.IsSidechain, IsCompactSummary: in.IsCompactSummary,
		Message: chat.Message{ID: in.Message.ID, Role: in.Message.Role, Model: in.Message.Model},
	}
	if in.Type == "assistant" {
		out.Message.Usage = in.Message.Usage
	}
	isPrompt := in.Type == "user" && !in.IsSidechain
	var text string
	if json.Unmarshal(in.Message.Content, &text) == nil {
		if text == "" {
			return nil, false
		}
		if isPrompt {
			out.Version, out.Cwd = in.Version, in.Cwd
		}
		cut, _ := chat.Truncate(text, chat.TextMax)
		out.Message.Content = cut
	} else {
		var blocks []contentBlock
		if json.Unmarshal(in.Message.Content, &blocks) != nil {
			return nil, false
		}
		kept := make([]chat.Block, 0, len(blocks))
		for _, block := range blocks {
			if compact, ok := compactBlock(block); ok {
				kept = append(kept, compact)
			}
		}
		if len(kept) == 0 {
			return nil, false
		}
		if isPrompt && kept[0].Type != "tool_result" {
			out.Version, out.Cwd = in.Version, in.Cwd
		}
		out.Message.Content = kept
		encoded, err := json.Marshal(out)
		if err != nil {
			return nil, false
		}
		return chat.WithPreviews(out, kept, encoded, max), true
	}
	encoded, err := json.Marshal(out)
	if err != nil {
		return nil, false
	}
	return encoded, true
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
		return chat.Block{Type: "thinking", Thinking: text, Truncated: cut}, true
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
