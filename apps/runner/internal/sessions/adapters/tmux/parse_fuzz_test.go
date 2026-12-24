package tmux

import (
	"fmt"
	"strings"
	"testing"
)

// FuzzPanes puts any title a program can set beside a pane after it: the
// title comes back whole and the next pane is still read. The regression is
// a title whose tab shifts the fields, or takes the next session's line.
func FuzzPanes(f *testing.F) {
	f.Add("✳ Claude Code\twith a tab")
	f.Add("")
	f.Add("opp-x\t0\t0\t1\t")
	f.Fuzz(func(t *testing.T, title string) {
		if strings.Contains(title, "\n") {
			t.Skip("tmux writes one line a pane")
		}
		panes := parsePanes(fmt.Sprintf("opp-a\t0\t1\t1\t%s\nopp-b\t2\t0\t0\tshell\n", title))
		if len(panes) != 2 || panes[0].Title != strings.TrimSpace(title) || panes[0].Session != "opp-a" ||
			panes[0].Pane != 1 || !panes[0].Active || panes[1].Session != "opp-b" || panes[1].Window != 2 {
			t.Fatalf("read %+v beside the title %q", panes, title)
		}
	})
}

// FuzzTmuxOutput feeds the parsers what no tmux would write: a line they
// cannot read is skipped, and never panics, which would end the whole runner.
func FuzzTmuxOutput(f *testing.F) {
	f.Add("opp-a\t0\t0\t1\ttitle\ngarbage\nopp-b\tx\t0\t1\ttitle")
	f.Add("opp-a\n\nopp-a" + viewMark + "1\n")
	f.Fuzz(func(t *testing.T, out string) {
		for _, pane := range parsePanes(out) {
			if pane.Session == "" || strings.Contains(pane.Session, viewMark) {
				t.Fatalf("a pane of session %q from %q", pane.Session, out)
			}
		}
		for name, clients := range parseClients(out) {
			if clients < 1 || strings.Contains(name, viewMark) {
				t.Fatalf("%d clients of %q from %q", clients, name, out)
			}
		}
	})
}
