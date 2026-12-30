package transcript

import (
	"bytes"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// The lines of a file come back last first, each once and whole, however the
// reads fall on them. What breaks this: a line cut where a read starts, whose
// halves then read as no entry at all.
func TestLinesBackGivesEveryLineWholeWhereverAReadStarts(t *testing.T) {
	long := bytes.Repeat([]byte("x"), followReadMax*2+17)
	short := []byte("a line")
	for name, lines := range map[string][][]byte{
		"nothing":                             nil,
		"a line longer than two reads":        {short, long, short},
		"a line that ends where a read does":  {short, long[:followReadMax-1], short},
		"a read that starts on a line's end":  {long[:100], long[:followReadMax-8], short},
		"empty lines":                         {{}, short, {}, {}},
		"one that fills a read, then another": {long[:followReadMax-1], long[:followReadMax-1]},
	} {
		t.Run(name, func(t *testing.T) {
			var file []byte
			var starts []int64
			for _, text := range lines {
				starts = append(starts, int64(len(file)))
				file = append(append(file, text...), '\n')
			}
			path := filepath.Join(t.TempDir(), "t.jsonl")
			if err := os.WriteFile(path, file, 0o600); err != nil {
				t.Fatal(err)
			}
			back, err := openLinesBack(path, int64(len(file)))
			if err != nil {
				t.Fatal(err)
			}
			defer back.Close()
			for i, text := range slices.Backward(lines) {
				got, ok, err := back.Next()
				if err != nil || !ok {
					t.Fatalf("no line %d: %v", i, err)
				}
				if got.at != starts[i] || !bytes.Equal(got.text, text) {
					t.Fatalf("line %d is %d bytes at %d, want %d at %d", i, len(got.text), got.at, len(text), starts[i])
				}
			}
			if _, ok, err := back.Next(); ok || err != nil {
				t.Fatalf("a line before the first: %v, %v", ok, err)
			}
		})
	}
}
