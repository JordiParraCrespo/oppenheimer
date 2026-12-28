package claude_test

import (
	"encoding/json"
	"strings"
	"syscall"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// A page read on request sends a Claude Code reply over the chat view's cut
// (24 KiB) whole, in pieces across entries of the same line, each after the
// first saying at which byte of the text it starts.

type pagePiece struct {
	UUID    string `json:"uuid"`
	Message struct {
		Content []struct {
			Type      string `json:"type"`
			Text      string `json:"text"`
			Name      string `json:"name"`
			Truncated bool   `json:"truncated"`
			Continues *int   `json:"continues"`
		} `json:"content"`
	} `json:"message"`
}

// joinPieces is the text of a's long reply put back together from its pieces,
// failing on a gap or an overlap between two of them.
// entryMax is the entry bound pageOf reads with.
const entryMax = 64 << 10

func joinPieces(t *testing.T, entries []string) (string, []pagePiece) {
	t.Helper()
	var text strings.Builder
	var pieces []pagePiece
	for i, raw := range entries {
		if len(raw) > entryMax {
			t.Fatalf("entry %d is %d bytes, over the entry bound %d", i, len(raw), entryMax)
		}
		var piece pagePiece
		if err := json.Unmarshal([]byte(raw), &piece); err != nil {
			t.Fatal(err)
		}
		pieces = append(pieces, piece)
		for n, block := range piece.Message.Content {
			if block.Continues != nil && n > 0 {
				t.Fatalf("entry %d has a piece that is not its first block", i)
			}
			if block.Type != "text" {
				continue
			}
			at := 0
			if block.Continues != nil {
				at = *block.Continues
			}
			if at != text.Len() {
				t.Fatalf("entry %d continues at byte %d, after %d bytes: a gap or an overlap", i, at, text.Len())
			}
			if !utf8.ValidString(block.Text) {
				t.Fatalf("entry %d splits a character", i)
			}
			text.WriteString(block.Text)
		}
	}
	return text.String(), pieces
}

func longReply(uuid, text string) string {
	line, _ := json.Marshal(map[string]any{
		"type": "assistant", "uuid": uuid,
		"message": map[string]any{"role": "assistant", "content": []any{
			map[string]any{"type": "text", "text": text},
			map[string]any{"type": "tool_use", "id": "t1", "name": "Bash", "input": map[string]any{"command": "ls"}},
		}},
	})
	return string(line)
}

// Regression: a long reply reached a bot or `opp` cut at 24 KiB, the rest of
// it never sent, so the person had to ask the agent for a shorter version.
func TestALongReplyIsSentWholeInPiecesThatJoinExactly(t *testing.T) {
	for _, tc := range []struct{ name, text string }{
		{"accents, scripts and emoji", strings.Repeat("Ça marche: és ñandú, 日本語のテキスト, 🧪🚀 done. ", 3_000)},
		{"text that JSON escapes six-fold", strings.Repeat("<a&b>", 8_000)},
		{"over the cut, within one entry", strings.Repeat("Informe: el niño comió piña 🍍, 日本語 🧪; ", 900)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			projects := write(t,
				`{"type":"user","uuid":"p0","message":{"role":"user","content":"Explain it all"}}`,
				longReply("a0", tc.text))
			page := pageOf(t, projects, app.TranscriptPageRequest{})
			if page.Dropped != 0 {
				t.Fatalf("%d entries dropped", page.Dropped)
			}
			joined, pieces := joinPieces(t, page.Entries[1:])
			if joined != tc.text {
				t.Fatalf("joined %d bytes of %d", len(joined), len(tc.text))
			}
			for i, piece := range pieces {
				if piece.UUID != "a0" {
					t.Fatalf("piece %d is from %q", i, piece.UUID)
				}
				first := piece.Message.Content[0]
				last := i == len(pieces)-1
				if first.Type == "text" && first.Truncated == last && len(piece.Message.Content) == 1 {
					t.Fatalf("piece %d truncated = %v", i, first.Truncated)
				}
			}
			tail := pieces[len(pieces)-1].Message.Content
			if tail[len(tail)-1].Name != "Bash" {
				t.Fatalf("the reply's tool call is not after its text: %+v", tail)
			}
		})
	}
}

// A reply within the chat view's cut is the chat view's one entry, unchanged.
func TestAReplyWithinTheCutIsOneEntry(t *testing.T) {
	projects := write(t, longReply("a0", strings.Repeat("é", 1_000)))
	page := pageOf(t, projects, app.TranscriptPageRequest{})
	if len(page.Entries) != 1 || strings.Contains(page.Entries[0], "continues") {
		t.Fatalf("entries = %v", page.Entries)
	}
}

// A prompt the person pasted, over the cut, is a string in the transcript:
// it comes whole too. Regression: it was cut with nothing saying so.
func TestALongPastedPromptIsSentWhole(t *testing.T) {
	text := strings.Repeat("línea pegada ✓\n", 4_000)
	line, _ := json.Marshal(map[string]any{
		"type": "user", "uuid": "p0", "message": map[string]any{"role": "user", "content": text},
	})
	page := pageOf(t, write(t, string(line)), app.TranscriptPageRequest{})
	if joined, _ := joinPieces(t, page.Entries); joined != text {
		t.Fatalf("joined %d bytes of %d", len(joined), len(text))
	}
}

// A reply past what one page holds in bytes (256 KiB) comes as far as the
// page goes, its last piece marked truncated and the rest counted as dropped:
// cut, said so, never passed off as whole.
func TestAReplyPastThePagesBytesSaysItWasCut(t *testing.T) {
	text := strings.Repeat("ñ🧪", 80_000)
	page := pageOf(t, write(t, longReply("a0", text)), app.TranscriptPageRequest{})
	joined, pieces := joinPieces(t, page.Entries)
	last := pieces[len(pieces)-1].Message.Content[0]
	if page.Dropped == 0 || !last.Truncated || !strings.HasPrefix(text, joined) || len(joined) >= len(text) {
		t.Fatalf("dropped %d, last truncated %v, joined %d of %d", page.Dropped, last.Truncated, len(joined), len(text))
	}
}

// A reply's pieces count as the one entry its line was against the page's
// limit, so a bot asking for one entry gets all of the reply. Regression: a
// page of one entry kept the reply's first piece and dropped the rest.
func TestAReplysPiecesCountAsOneEntryAgainstTheLimit(t *testing.T) {
	text := strings.Repeat("ñandú 🧪 ", 20_000)
	page := pageOf(t, write(t, longReply("a0", text), longReply("a1", "short")), app.TranscriptPageRequest{Limit: 1})
	joined, pieces := joinPieces(t, page.Entries)
	if joined != text || page.Dropped != 0 || len(pieces) < 3 || pieces[len(pieces)-1].UUID != "a0" {
		t.Fatalf("joined %d of %d bytes in %d entries, dropped %d", len(joined), len(text), len(pieces), page.Dropped)
	}
}

// A reply of quotes and backslashes, which the link's frame escapes again,
// is bounded by what it takes there: the page still fits the frame (512 KB).
// Regression: a page under 256 KB of entries passed the frame's bound once
// escaped, the runner could not send it, and every read of it timed out.
func TestAPageOfEscapesFitsTheLinksFrame(t *testing.T) {
	text := strings.Repeat(`"\`, 60_000)
	page := pageOf(t, write(t, longReply("a0", text)), app.TranscriptPageRequest{})
	frame, err := json.Marshal(page.Entries)
	if err != nil {
		t.Fatal(err)
	}
	if len(frame) > 300<<10 {
		t.Fatalf("the page's entries take %d bytes in a frame", len(frame))
	}
}

// A reply of megabytes costs a page about what one of a megabyte does: the
// split never encodes more than an entry's worth per try, and stops at what a
// page could keep. Regression: each piece encoded the whole rest of the text,
// so a 21 MB line took 75 s of the host's CPU for a 256 KB page. The bound
// is far from both: about 3 s now, under 30 s with the race detector on, 45 s
// allowed. It is the CPU's time that counts: beside the other jobs of a full
// run, the clock shows twice as much.
func TestAReplyOfMegabytesIsSplitInBoundedTime(t *testing.T) {
	text := strings.Repeat("ñandú 🧪 informe ", 1_000_000)
	projects := write(t, longReply("a0", text))
	began := cpuTime(t)
	page := pageOf(t, projects, app.TranscriptPageRequest{})
	if took := cpuTime(t) - began; took > 45*time.Second {
		t.Fatalf("a %d-byte reply took %v of CPU to page", len(text), took)
	}
	joined, pieces := joinPieces(t, page.Entries)
	last := pieces[len(pieces)-1].Message.Content[0]
	if !strings.HasPrefix(text, joined) || !last.Truncated || page.Dropped == 0 {
		t.Fatalf("joined %d of %d bytes, last truncated %v, dropped %d", len(joined), len(text), last.Truncated, page.Dropped)
	}
}

// cpuTime is how long the CPU has worked for this process.
func cpuTime(t *testing.T) time.Duration {
	t.Helper()
	var usage syscall.Rusage
	if err := syscall.Getrusage(syscall.RUSAGE_SELF, &usage); err != nil {
		t.Fatal(err)
	}
	return time.Duration(usage.Utime.Nano() + usage.Stime.Nano())
}
