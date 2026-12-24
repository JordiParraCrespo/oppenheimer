package transcript

import (
	"encoding/json"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// claudeChatLine is the part of a Claude Code transcript line the chat view
// reads.
type claudeChatLine struct {
	Type             string `json:"type"`
	UUID             string `json:"uuid"`
	Timestamp        string `json:"timestamp"`
	IsMeta           bool   `json:"isMeta"`
	IsSidechain      bool   `json:"isSidechain"`
	IsCompactSummary bool   `json:"isCompactSummary"`
	Message          *struct {
		ID      string          `json:"id"`
		Role    string          `json:"role"`
		Model   string          `json:"model"`
		Content json.RawMessage `json:"content"`
		Usage   *chat.Usage     `json:"usage"`
	} `json:"message"`
}

// claudeBlock is one content block, read loosely: each type uses a few of
// these fields.
type claudeBlock struct {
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

// chat.Entry turns one transcript line into a chat entry, or reports none
// for a line the chat does not show: the CLI's bookkeeping, a message with
// nothing left in it. An empty thinking block (the CLI keeps only its
// signature) is dropped, and long text is cut at a rune boundary with the
// block marked truncated. An image, pasted or in a tool's result, is sent as
// a preview the entry's bytes still have room for, under max, and only named
// when none fits.
func (claudeReader) chatEntry(line []byte, max int) ([]byte, bool) {
	var in claudeChatLine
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
	var text string
	if json.Unmarshal(in.Message.Content, &text) == nil {
		if text == "" {
			return nil, false
		}
		cut, _ := chat.Truncate(text, chat.TextMax)
		out.Message.Content = cut
	} else {
		var blocks []claudeBlock
		if json.Unmarshal(in.Message.Content, &blocks) != nil {
			return nil, false
		}
		kept := make([]chat.Block, 0, len(blocks))
		images := 0
		for _, block := range blocks {
			if compact, ok := compactBlock(block); ok {
				kept = append(kept, compact)
				images += len(compact.Sources)
			}
		}
		if len(kept) == 0 {
			return nil, false
		}
		out.Message.Content = kept
		encoded, err := json.Marshal(out)
		if err != nil {
			return nil, false
		}
		if images == 0 {
			return encoded, true
		}
		return withPreviews(out, kept, encoded, images, max)
	}
	encoded, err := json.Marshal(out)
	if err != nil {
		return nil, false
	}
	return encoded, true
}

// withPreviews fills in the previews of the entry's images, the room it
// has left under max shared between them, and encodes it again. An entry the
// previews took over max (they cannot, by their budget) goes without them.
func withPreviews(out chat.Entry, kept []chat.Block, bare []byte, images, max int) ([]byte, bool) {
	share := (max - len(bare) - images*chat.PreviewOverhead) / images
	if share < chat.PreviewMinBytes {
		return bare, true
	}
	for i := range kept {
		for n, slot := range kept[i].Slots() {
			*slot = chat.PreviewImage(kept[i].Sources[n], share)
		}
	}
	encoded, err := json.Marshal(out)
	if err != nil || len(encoded) > max {
		return bare, true
	}
	return encoded, true
}

func compactBlock(block claudeBlock) (chat.Block, bool) {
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
	var blocks []claudeBlock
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
	var blocks []claudeBlock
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
