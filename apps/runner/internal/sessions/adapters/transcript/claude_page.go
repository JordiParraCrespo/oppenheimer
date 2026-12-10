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
		return []pageBlock{longText(text)}, true
	}
	var blocks []claudeBlock
	if json.Unmarshal(raw, &blocks) != nil {
		return nil, false
	}
	out := make([]pageBlock, 0, len(blocks))
	long := false
	for _, block := range blocks {
		if block.Type == "text" && len(block.Text) > chatTextMax {
			out = append(out, longText(block.Text))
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
	// cut is a text over pageTextMax, kept to that: its last piece is
	// truncated however it ends.
	cut bool
}

// pageTextMax is the most of one text a page splits: four times what a page
// holds (256 KB), so whatever of it a page keeps is whole, and a line of
// megabytes costs no more to split than this.
const pageTextMax = 1 << 20

func longText(text string) pageBlock {
	if len(text) <= pageTextMax {
		return pageBlock{text: text}
	}
	return pageBlock{text: text[:runeEnd(text, pageTextMax)], cut: true}
}

// pageTextBlock is a piece of a long text as a block: where in the text it
// starts, and whether more of the text follows it.
type pageTextBlock struct {
	chatBlock
	Continues *int `json:"continues,omitempty"`
}

// packBlocks lays a line's blocks out in as few entries of at most max bytes
// as hold them. A long text goes in pieces cut at rune boundaries, each as
// long as the entry it is in has room for, so the next piece always opens the
// next entry: a piece after the first is its entry's first block. A block
// other than a text that cannot fit even alone is an entry of its own over
// max, which the page leaves out and counts, as it does an entry of the chat
// view's; a text that cannot fit a character (never, at 64 KB) is cut there.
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
	cut := false
	piece := func(text string, at, end int) pageTextBlock {
		block := pageTextBlock{chatBlock: chatBlock{Type: "text", Text: text[at:end], Truncated: end < len(text) || cut}}
		if at > 0 {
			offset := at
			block.Continues = &offset
		}
		return block
	}
	// longest is where the longest piece from at that fits beside current
	// ends; at when none does. A piece is never longer than max, which its
	// entry could not hold, so each probe encodes at most an entry's worth.
	longest := func(text string, at int) int {
		limit := len(text)
		if limit-at > max {
			limit = runeEnd(text, at+max)
		}
		if fits(piece(text, at, limit)) {
			return limit
		}
		low, high := at, limit
		for high-low > 1 {
			mid := runeEnd(text, low+(high-low)/2)
			if mid <= low {
				mid = low + 1
				for mid < len(text) && !utf8.RuneStart(text[mid]) {
					mid++
				}
			}
			if mid >= high {
				break
			}
			if fits(piece(text, at, mid)) {
				low = mid
			} else {
				high = mid
			}
		}
		return low
	}
	for _, block := range blocks {
		if block.compact != nil {
			if fits(*block.compact) {
				current = append(current, *block.compact)
				continue
			}
			flush()
			if fits(*block.compact) {
				current = append(current, *block.compact)
			} else if encoded := encode([]any{*block.compact}); encoded != nil {
				entries = append(entries, encoded)
			}
			continue
		}
		text := block.text
		cut = block.cut
		for at := 0; at < len(text); {
			end := longest(text, at)
			if end < len(text) && len(current) > 0 {
				// Not all of it fits here: it starts an entry of its own, so
				// every piece after it can open one.
				flush()
				end = longest(text, at)
			}
			if end == at {
				break
			}
			current = append(current, piece(text, at, end))
			at = end
			if at < len(text) {
				flush()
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
