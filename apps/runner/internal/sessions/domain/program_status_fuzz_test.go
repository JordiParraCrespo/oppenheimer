package domain

import (
	"strings"
	"testing"
	"unicode"
	"unicode/utf8"
)

// FuzzParseProgramStatus reads any report a program can write in its
// terminal: what the console shows of it is a state the protocol names, and
// text that is whole characters, on one line and within its limit.
func FuzzParseProgramStatus(f *testing.F) {
	f.Add("state=blocked:kind=permission:progress=40:msg=QXBwbHk/")
	f.Add("state=done:title=G1sybQ==:app=\xff\x1b[2J")
	f.Add("state=working:progress=101:msg====")
	f.Fuzz(func(t *testing.T, payload string) {
		status, ok := ParseProgramStatus(payload)
		if !ok {
			return
		}
		if !programStates[status.State] || (status.Progress != nil && (*status.Progress < 0 || *status.Progress > 100)) {
			t.Fatalf("read %+v from %q", status, payload)
		}
		for name, text := range map[string]string{"title": status.Title, "message": status.Message} {
			if !utf8.ValidString(text) || strings.ContainsFunc(text, unicode.IsControl) || utf8.RuneCountInString(text) > maxProgramText {
				t.Fatalf("the %s reads %q from %q", name, text, payload)
			}
		}
	})
}
