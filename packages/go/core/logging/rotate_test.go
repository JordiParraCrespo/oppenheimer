//go:build darwin || linux

package logging

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func openLog(t *testing.T, path string) *os.File {
	t.Helper()
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = f.Close() })
	return f
}

func read(t *testing.T, path string) string {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

// What breaks this: a daemon that runs for months fills the disk with its log,
// or a rotation that loses lines written while it happens.
func TestALogIsRotatedWithoutLosingALine(t *testing.T) {
	path := filepath.Join(t.TempDir(), "runner.log")
	log, err := Rotating(openLog(t, path), path, Rotation{MaxBytes: 1000, Keep: 3})
	if err != nil {
		t.Fatal(err)
	}
	// 200 lines of 10 bytes: two files' worth, from ten writers at once.
	var writers sync.WaitGroup
	for w := range 10 {
		writers.Go(func() {
			for n := range 20 {
				_, _ = fmt.Fprintf(log, "line %04d\n", w*20+n)
			}
		})
	}
	writers.Wait()

	all := read(t, path+".1") + read(t, path)
	for n := range 200 {
		if line := fmt.Sprintf("line %04d\n", n); strings.Count(all, line) != 1 {
			t.Fatalf("%q is in the files %d times, want once", line, strings.Count(all, line))
		}
	}
	for _, line := range []string{"c", "d", "e"} {
		_, _ = log.Write([]byte(strings.Repeat(line, 999) + "\n"))
	}
	if got := read(t, path+".2"); !strings.HasPrefix(got, "c") {
		t.Fatalf("the oldest file kept starts %.10q", got)
	}
	if _, err := os.Stat(path + ".3"); err == nil {
		t.Fatal("a fourth file was kept")
	}
}

// What breaks this: a panic, which the Go runtime writes to the descriptor and
// not through the logger, landing in a file already moved aside.
func TestWhatIsWrittenPastTheLoggerFollowsTheRotation(t *testing.T) {
	path := filepath.Join(t.TempDir(), "runner.err.log")
	stream := openLog(t, path)
	_, _ = stream.WriteString(strings.Repeat("x", 100))
	if _, err := Rotating(stream, path, Rotation{MaxBytes: 100, Keep: 2}); err != nil {
		t.Fatal(err)
	}
	_, _ = stream.WriteString("panic")
	if got := read(t, path); got != "panic" {
		t.Fatalf("the new file holds %q", got)
	}
}

// What breaks this: `runner run` typed in a terminal moving aside the log the
// service's own runner is writing.
func TestAFileAnotherProcessWritesIsLeftAlone(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "runner.log")
	if err := os.WriteFile(path, []byte(strings.Repeat("x", 100)), 0o600); err != nil {
		t.Fatal(err)
	}
	elsewhere := openLog(t, filepath.Join(dir, "terminal"))
	log, err := Rotating(elsewhere, path, Rotation{MaxBytes: 10, Keep: 2})
	if err != nil {
		t.Fatal(err)
	}
	_, _ = log.Write([]byte("typed in a terminal, well past ten bytes"))
	if got := read(t, path); len(got) != 100 {
		t.Fatalf("the service's log holds %d bytes, want its 100", len(got))
	}
}
