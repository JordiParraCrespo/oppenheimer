package atomicfile_test

import (
	"io/fs"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/atomicfile"
)

type writer func(string, []byte, fs.FileMode) error

var writers = map[string]writer{"Write": atomicfile.Write, "WriteUnflushed": atomicfile.WriteUnflushed}

func names(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, e := range entries {
		out = append(out, e.Name())
	}
	return out
}

// The file holds the new content in the mode asked for, whatever mode the old
// one had, and nothing else is left in the folder. Regresses if a key written
// over a readable file stays readable.
func TestWriteReplacesTheFileAndItsMode(t *testing.T) {
	for name, write := range writers {
		t.Run(name, func(t *testing.T) {
			dir := t.TempDir()
			path := filepath.Join(dir, "x.json")
			if err := os.WriteFile(path, []byte("a longer old content"), 0o644); err != nil { //nolint:gosec // the mode to be replaced
				t.Fatal(err)
			}
			if err := write(path, []byte("new"), 0o600); err != nil {
				t.Fatal(err)
			}
			if raw, _ := os.ReadFile(path); string(raw) != "new" {
				t.Fatalf("content = %q", raw)
			}
			info, err := os.Stat(path)
			if err != nil {
				t.Fatal(err)
			}
			if info.Mode().Perm() != 0o600 {
				t.Fatalf("mode = %#o, want 0600", info.Mode().Perm())
			}
			if got := names(t, dir); len(got) != 1 {
				t.Fatalf("left in the folder: %v", got)
			}
		})
	}
}

// A write that cannot finish leaves what was at path as it was, and no
// temporary file beside it.
func TestAFailedWriteLeavesNothingBehind(t *testing.T) {
	for name, write := range writers {
		t.Run(name, func(t *testing.T) {
			dir := t.TempDir()
			path := filepath.Join(dir, "x.json")
			// A folder with something in it cannot be renamed over.
			if err := os.MkdirAll(filepath.Join(path, "kept"), 0o700); err != nil {
				t.Fatal(err)
			}
			if err := write(path, []byte("new"), 0o600); err == nil {
				t.Fatal("wrote over a folder")
			}
			if got := names(t, dir); len(got) != 1 || got[0] != "x.json" {
				t.Fatalf("left in the folder: %v", got)
			}
			if got := names(t, path); len(got) != 1 {
				t.Fatalf("the folder at path now holds %v", got)
			}
		})
	}
}

// A file set aside keeps its content under a name of its own, twice over, and
// leaves its path free.
func TestSetAsideKeepsTheFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "x.json")
	kept := map[string]string{}
	for _, content := range []string{"first", "second"} {
		if err := atomicfile.Write(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		at, err := atomicfile.SetAside(path)
		if err != nil {
			t.Fatal(err)
		}
		kept[at] = content
		if when, ok := atomicfile.SetAsideAt(at); !ok || time.Since(when) > time.Minute {
			t.Fatalf("%s was set aside at %v, %v", at, when, ok)
		}
	}
	if _, ok := atomicfile.SetAsideAt(path); ok {
		t.Fatal("a file in its place was set aside")
	}
	if len(kept) != 2 || len(names(t, dir)) != 2 {
		t.Fatalf("kept %v, in a folder with %v", kept, names(t, dir))
	}
	for at, content := range kept {
		if raw, _ := os.ReadFile(at); string(raw) != content {
			t.Fatalf("%s = %q, want %q", at, raw, content)
		}
	}
}
