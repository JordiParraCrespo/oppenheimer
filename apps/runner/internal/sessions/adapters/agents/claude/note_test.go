package claude_test

import (
	"encoding/base64"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// field is a length-delimited protobuf field, its value under 128 bytes.
func field(number byte, value string) string {
	return string([]byte{number<<3 | 2, byte(len(value))}) + value
}

// signature is a thinking block's as its API signs it: a version, then a header
// that ends on the block's kind, then the sealed text.
func signature(header string) string {
	sealed := field(2, field(1, "\x08\x13\x18\x02\x38\x01"+header)+field(2, "sealed"))
	return base64.StdEncoding.EncodeToString([]byte("\x08\x04" + sealed))
}

// What the agent tells the person between two calls comes as a thinking block
// whose signature calls it a narration. Regression: the chat folded it under
// "Thought for 1s", where the terminal prints it as a message.
func TestANoteIsToldFromAThought(t *testing.T) {
	note := signature(field(8, "narration"))
	for name, c := range map[string]struct {
		signature string
		note      bool
	}{
		"a note":                        {note, true},
		"a note, its padding dropped":   {strings.TrimRight(note, "="), true},
		"a note after fixed fields":     {signature("\x21eightbyt" + "\x2dfour" + field(8, "narration")), true},
		"a kind said twice, last wins":  {signature(field(8, "thinking") + field(8, "narration")), true},
		"a thought":                     {signature(field(8, "thinking")), false},
		"a signature of no kind":        {signature(""), false},
		"the kind in another field":     {signature(field(7, "narration")), false},
		"the kind as a number":          {signature("\x40\x09"), false},
		"no signature":                  {"", false},
		"not base64":                    {"sig!", false},
		"a field longer than its block": {signature(field(8, "narration") + "\x4a\x7f"), false},
		"a tag cut short":               {signature(field(8, "narration") + "\x80"), false},
		"a number cut short":            {signature(field(8, "narration") + "\x08\x80"), false},
		"a length cut short":            {signature(field(8, "narration") + "\x4a\x80"), false},
		"a wire type of its own":        {signature(field(8, "narration") + "\x0b"), false},
	} {
		t.Run(name, func(t *testing.T) {
			line := `{"type":"assistant","uuid":"a-1","message":{"role":"assistant","content":[{"type":"thinking","thinking":"The fix is live.","signature":"` + c.signature + `"}]}}`
			page := pageOf(t, write(t, promptLine, line), app.TranscriptPageRequest{})
			if len(page.Entries) != 2 {
				t.Fatalf("entries = %v", page.Entries)
			}
			block := decoded(t, page.Entries[1])["message"].(map[string]any)["content"].([]any)[0].(map[string]any)
			if block["type"] != "thinking" || block["thinking"] != "The fix is live." {
				t.Fatalf("the block = %v", block)
			}
			if got := block["note"] == true; got != c.note {
				t.Fatalf("note = %v, want %v", got, c.note)
			}
			if _, sent := block["signature"]; sent {
				t.Fatal("the signature was sent")
			}
		})
	}
}
