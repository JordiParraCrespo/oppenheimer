package statuspty

import (
	"fmt"
	"strings"
	"testing"
)

// FuzzFilter gives the filter any output a program can write, whole and a
// byte at a time: the pane gets the same bytes and the runner the same
// reports either way (feed checks both). The regression is a sequence lost,
// or leaked to the pane, because the PTY split it.
func FuzzFilter(f *testing.F) {
	f.Add("a\x1b]7501;?\x1b\\b\x1b]7501;state=working\x07c")
	f.Add("\x1bPtmux;\x1b\x1b]7501;state=done:msg=QQ==\x1b\x1b\\\x1b\\")
	f.Add("\x1b]7501;\x1b]7501;?\x07\x1b\x1b[A")
	f.Fuzz(func(t *testing.T, out string) {
		pane, _ := feed(t, out)
		if !strings.Contains(out, "7501") && pane != out {
			t.Fatalf("the pane got %q of %q, which reports nothing", pane, out)
		}
	})
}

// FuzzTable puts a process with any command line before another one: a
// process writes its own arguments, so they can hold anything, and must
// neither hide the next line nor panic, which would end the runner.
func FuzzTable(f *testing.F) {
	f.Add("claude --resume  x")
	f.Add("a\n501\v2\v3\v4\vb")
	f.Add("a\n501 12")
	f.Fuzz(func(t *testing.T, args string) {
		table := parseTable(fmt.Sprintf("  501  90     1    90 %s\n  501 91 90 90 sh -c x\n", args), 501)
		if len(table) == 0 {
			t.Fatalf("no process read beside %q", args)
		}
		if last := table[len(table)-1]; last.pid != 91 || last.ppid != 90 || last.pgid != 90 || last.args != "sh -c x" {
			t.Fatalf("the next process reads %+v beside %q", last, args)
		}
	})
}
