package lsof

import (
	"fmt"
	"strings"
	"testing"
)

// FuzzParse puts a process with any name before another one: the name comes
// back whole, and the port after it is still the second process's. Garbled
// lines are skipped and never panic, which would end the whole runner.
func FuzzParse(f *testing.F) {
	f.Add("node", "f12\nn[::1]:5173")
	f.Add("Google Chrome He", "n:\nn\nn[]:1\nn*:")
	f.Add("n*:80", "p\nc")
	f.Fuzz(func(t *testing.T, name, garbled string) {
		if strings.ContainsAny(name, "\r\n") || len(garbled) > 1000 {
			t.Skip("lsof writes one line a field")
		}
		if len(name) > 1000 {
			t.Skip("longer than any process name")
		}
		found := Parse(fmt.Appendf(nil, "p501\nc%s\nn127.0.0.1:5173\n%s\np777\ncpostgres\nn*:5432\n", name, garbled))
		if len(found) < 2 {
			t.Fatalf("read %+v, want both listeners", found)
		}
		first, last := found[0], found[len(found)-1]
		if first.PID != 501 || first.Process != name || first.Port != 5173 {
			t.Fatalf("the first listener is %+v, want %q on 5173", first, name)
		}
		if last.PID != 777 || last.Process != "postgres" || last.Port != 5432 {
			t.Fatalf("the last listener is %+v, want postgres on 5432", last)
		}
	})
}
