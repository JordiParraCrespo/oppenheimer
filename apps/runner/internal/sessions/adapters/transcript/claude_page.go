package transcript

import (
	"encoding/json"
	"time"
	"unicode/utf8"
)

// What a page read on request (`transcript.read`) carries of a Claude Code
// line that the chat view would cut. The chat view cuts a long text at
// chatTextMax, which is right for a screen; a reader with no screen (a bot,
// the CLI) wants the whole reply, so a page sends a text over that bound
// whole, split across consecutive entries of the same line. Each piece after
// the first is the first block of its entry and says, in `continues`, the
// byte of the text it starts at, so the control plane joins the pieces back
// in order and can tell a piece the page left out (one past its bounds) from
// the one before it. Every piece but the last is marked truncated, so a
// reader that does not join them still says the text goes on.

// pageSource is a chatSource whose pages are read with their own
// transcriber, not the chat view's.
type pageSource interface {
	pageTranscriber() chatTranscriber
}

// lineEntries is the transcriber of a file whose every line is complete and
// stands for any number of entries.
type lineEntries func(line []byte, max int) [][]byte

func (l lineEntries) line(raw []byte, max int) [][]byte { return l(raw, max) }

func (lineEntries) quiet(time.Duration, int) [][]byte { return nil }

func (lineEntries) holds() bool { return false }

// pageTranscriber implements pageSource for Claude Code.
func (c claudeReader) pageTranscriber() chatTranscriber { return lineEntries(c.pageEntries) }

// pageEntries is a line's entries on a page: the chat view's one entry,
// unless the line has a text over chatTextMax, which is split instead of cut.
func (c claudeReader) pageEntries(line []byte, max int) [][]byte {
	var in claudeChatLine
	if json.Unmarshal(line, &in) != nil || in.Message == nil || (in.Type != "user" && in.Type != "assistant") {
		return nil
	}
	blocks, long := pageBlocks(in.Message.Content)
	if !long {
		if entry, ok := c.chatEntry(line, max); ok {
			return [][]byte{entry}
		}
		return nil
	}
	out := chatEntry{
		Type: in.Type, UUID: in.UUID, Timestamp: in.Timestamp,
		IsMeta: in.IsMeta, IsSidechain: in.IsSidechain, IsCompactSummary: in.IsCompactSummary,
		Message: chatMessage{ID: in.Message.ID, Role: in.Message.Role, Model: in.Message.Model},
	}
	if in.Type == "assistant" {
		out.Message.Usage = in.Message.Usage
	}
	return packBlocks(out, blocks, max)
}

// pageBlocks is a message's content as the page's blocks, each long text
// whole, and whether any is long: nothing to split otherwise.
func pageBlocks(raw json.RawMessage) ([]pageBlock, bool) {
	var text string
	if json.Unmarshal(raw, &text) == nil {
		if len(text) <= chatTextMax {
			return nil, false
		}
		return []pageBlock{{text: text}}, true
	}
	var blocks []claudeBlock
	if json.Unmarshal(raw, &blocks) != nil {
		return nil, false
	}
	out := make([]pageBlock, 0, len(blocks))
	long := false
	for _, block := range blocks {
		if block.Type == "text" && len(block.Text) > chatTextMax {
			out = append(out, pageBlock{text: block.Text})
			long = true
			continue
		}
		if compact, ok := compactBlock(block); ok {
			compact.sources = nil
			out = append(out, pageBlock{compact: &compact})
		}
	}
	return out, long
}

// pageBlock is a block of a line being split: one already compacted, or a
// long text still whole.
type pageBlock struct {
	compact *chatBlock
	text    string
}

// pageTextBlock is a piece of a long text as a block: where in the text it
// starts, and whether more of the text follows it.
type pageTextBlock struct {
	chatBlock
	Continues *int `json:"continues,omitempty"`
}

// packBlocks lays a line's blocks out in as few entries of at most max bytes
// as hold them, splitting each long text at rune boundaries into the pieces
// that fit. A piece that cannot fit even alone (a text of escapes) is halved
// until it does; any other block that cannot is an entry of its own over max,
// which the page leaves out and counts, as it does an entry of the chat view's.
func packBlocks(out chatEntry, blocks []pageBlock, max int) [][]byte {
	var entries [][]byte
	var current []any
	encode := func(content []any) []byte {
		out.Message.Content = content
		encoded, err := json.Marshal(out)
		if err != nil {
			return nil
		}
		return encoded
	}
	flush := func() {
		if len(current) > 0 {
			if encoded := encode(current); encoded != nil {
				entries = append(entries, encoded)
			}
			current = nil
		}
	}
	fits := func(block any) bool {
		encoded := encode(append(current[:len(current):len(current)], block))
		return encoded != nil && len(encoded) <= max
	}
	place := func(block any) bool {
		if fits(block) {
			current = append(current, block)
			return true
		}
		flush()
		if fits(block) {
			current = append(current, block)
			return true
		}
		return false
	}
	for _, block := range blocks {
		if block.compact != nil {
			if !place(*block.compact) {
				if encoded := encode([]any{*block.compact}); encoded != nil {
					entries = append(entries, encoded)
				}
			}
			continue
		}
		text := block.text
		for at := 0; at < len(text); {
			size := min(chatTextMax, len(text)-at)
			for {
				end := runeEnd(text, at+size)
				piece := pageTextBlock{chatBlock: chatBlock{Type: "text", Text: text[at:end], Truncated: end < len(text)}}
				if at > 0 {
					offset := at
					piece.Continues = &offset
				}
				if place(piece) {
					at = end
					break
				}
				if size <= utf8.UTFMax {
					// Not even a character fits an entry of its own: what is
					// left of the text is cut, as the chat view cuts it.
					at = len(text)
					if n := len(current); n > 0 {
						if last, ok := current[n-1].(pageTextBlock); ok {
							last.Truncated = true
							current[n-1] = last
						}
					}
					break
				}
				size /= 2
			}
		}
	}
	flush()
	return entries
}

// runeEnd is end moved back to where a rune starts, so no piece splits one;
// never before the rune that starts at or after end's own.
func runeEnd(s string, end int) int {
	if end >= len(s) {
		return len(s)
	}
	for back := end; back > end-utf8.UTFMax && back > 0; back-- {
		if utf8.RuneStart(s[back]) {
			return back
		}
	}
	return end
}
