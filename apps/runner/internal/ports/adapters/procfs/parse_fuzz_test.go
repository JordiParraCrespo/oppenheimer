package procfs

import (
	"strings"
	"testing"
)

// FuzzTable feeds the kernel's socket table garbled: a line it cannot read is
// skipped, what it keeps is an address and a port, and nothing panics, which
// would end the whole runner.
func FuzzTable(f *testing.F) {
	const header = "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n"
	f.Add(header + "   0: 0100007F:1435 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 41 1 0 100 0 0 10 0\n")
	f.Add(header + "   0: 00000000000000000000000001000000:0BB8 0:0 0A 0 0 0 0 0 42")
	f.Add(header + "0: 7F:1 0 0A 0 0 0 0 0 1\n0: : 0 0A 0 0 0 0 0 2")
	f.Fuzz(func(t *testing.T, table string) {
		found := map[string]socket{}
		_ = parseTable(strings.NewReader(table), found)
		for inode, s := range found {
			if !s.addr.IsValid() || s.port < 0 || s.port > 65535 {
				t.Fatalf("socket %s is %+v from %q", inode, s, table)
			}
		}
	})
}
