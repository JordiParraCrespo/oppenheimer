package crash

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const crashIn = "CRASH_TEST_DIR"

// TestMain is the process that crashes when a test starts it as one: only a
// real one shows what the runtime writes.
func TestMain(m *testing.M) {
	dir := os.Getenv(crashIn)
	if dir == "" {
		os.Exit(m.Run())
	}
	if _, err := Record(dir); err != nil {
		fmt.Println(err)
		os.Exit(3)
	}
	done := make(chan struct{})
	go func() { panic("no session to read") }()
	<-done
}

func crashOnce(t *testing.T, dir string) {
	t.Helper()
	cmd := exec.CommandContext(t.Context(), os.Args[0])
	cmd.Env = append(os.Environ(), crashIn+"="+dir)
	if out, err := cmd.CombinedOutput(); !strings.Contains(string(out), "no session to read") {
		t.Fatalf("the process did not crash: %v\n%s", err, out)
	}
}

// What breaks this: a runner that crashes at night and is started again by the
// service manager with nothing left to say it did, or why.
func TestTheNextStartIsToldOfACrashOnce(t *testing.T) {
	dir := t.TempDir()
	if last, err := Record(dir); err != nil || last != nil {
		t.Fatalf("a first start was told of %+v, %v", last, err)
	}
	crashOnce(t, dir)
	// Whoever looks before the next start, which may never come, sees it too.
	if kept, err := Kept(dir); err != nil || len(kept) != 1 || kept[0].Reason != "panic: no session to read" {
		t.Fatalf("before the next start kept %+v, %v", kept, err)
	}

	last, err := Record(dir)
	if err != nil {
		t.Fatal(err)
	}
	if last == nil || last.Reason != "panic: no session to read" || time.Since(last.At) > time.Minute {
		t.Fatalf("told of %+v", last)
	}
	report, err := os.ReadFile(last.Path)
	if err != nil || strings.Count(string(report), "goroutine ") < 2 {
		t.Fatalf("the report holds %q, %v; want every goroutine", report, err)
	}
	if again, err := Record(dir); err != nil || again != nil {
		t.Fatalf("told again of %+v, %v", again, err)
	}
	if kept, err := Kept(dir); err != nil || len(kept) != 1 || kept[0].Path != last.Path {
		t.Fatalf("kept %+v, %v", kept, err)
	}
}

// What breaks this: a runner that crashes on every start filling the disk.
func TestOnlyTheNewestCrashesAreKept(t *testing.T) {
	dir := t.TempDir()
	start := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	for n := range 8 {
		path := filepath.Join(dir, current)
		if err := os.WriteFile(path, []byte("panic: again\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		at := start.Add(time.Duration(n) * time.Hour)
		if err := os.Chtimes(path, at, at); err != nil {
			t.Fatal(err)
		}
		if _, err := Record(dir); err != nil {
			t.Fatal(err)
		}
	}
	kept, err := Kept(dir)
	if err != nil || len(kept) != keep || !kept[0].At.Equal(start.Add(7*time.Hour)) {
		t.Fatalf("kept %+v, %v", kept, err)
	}
}
