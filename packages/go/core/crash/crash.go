// Package crash keeps what the Go runtime prints when it kills the process (a
// panic nobody recovered, a concurrent map write, an exhausted stack), so the
// next start can say that the last one crashed, and with what.
//
// It does not see a process killed from outside: out of memory, a SIGKILL, a
// power cut.
package crash

import (
	"bufio"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime/debug"
	"slices"
	"strings"
	"time"
)

const (
	// current is what the running process would crash into. It is empty for
	// as long as it has not.
	current = "crash.txt"
	prefix  = "crash-"
	suffix  = ".txt"
	stamp   = "20060102T150405Z"
	// keep is how many crashes are kept, the newest.
	keep = 5
)

// Crash is one the process did not survive.
type Crash struct {
	// Path is the file with the whole report, every goroutine's stack.
	Path string
	At   time.Time
	// Reason is its first line, as the runtime worded it.
	Reason string
}

// Record has the runtime write a crash of this process to dir, beside
// standard error. It returns the one that ended the last process recording to
// dir, once: nil when it did not crash.
//
// One process at a time may record to dir.
func Record(dir string) (last *Crash, err error) {
	path := filepath.Join(dir, current)
	if info, statErr := os.Stat(path); statErr == nil && info.Size() > 0 { //nolint:gosec // in the folder the caller keeps its logs in
		at := info.ModTime().UTC()
		kept := filepath.Join(dir, prefix+at.Format(stamp)+suffix)
		if err := os.Rename(path, kept); err != nil { //nolint:gosec // in the folder the caller keeps its logs in
			return nil, err
		}
		last = &Crash{Path: kept, At: at, Reason: reason(kept)}
		err = prune(dir)
	}
	file, openErr := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600) //nolint:gosec // in the folder the caller keeps its logs in
	if openErr != nil {
		return last, errors.Join(err, openErr)
	}
	// The runtime keeps a descriptor of its own.
	defer func() { _ = file.Close() }()
	debug.SetTraceback("all")
	return last, errors.Join(err, debug.SetCrashOutput(file, debug.CrashOptions{}))
}

// Kept is the crashes in dir, the newest first, one that no start has named
// yet included.
func Kept(dir string) ([]Crash, error) {
	entries, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var kept []Crash
	for _, entry := range entries {
		if entry.Name() == current {
			if info, err := entry.Info(); err == nil && info.Size() > 0 {
				path := filepath.Join(dir, current)
				kept = append(kept, Crash{Path: path, At: info.ModTime().UTC(), Reason: reason(path)})
			}
			continue
		}
		name, ok := strings.CutPrefix(entry.Name(), prefix)
		if !ok {
			continue
		}
		at, err := time.Parse(stamp, strings.TrimSuffix(name, suffix))
		if err != nil {
			continue
		}
		path := filepath.Join(dir, entry.Name())
		kept = append(kept, Crash{Path: path, At: at, Reason: reason(path)})
	}
	slices.SortFunc(kept, func(a, b Crash) int { return b.At.Compare(a.At) })
	return kept, nil
}

func prune(dir string) error {
	kept, err := Kept(dir)
	for n, old := range kept {
		if n >= keep {
			err = errors.Join(err, os.Remove(old.Path))
		}
	}
	return err
}

func reason(path string) string {
	file, err := os.Open(path) //nolint:gosec // in the folder the caller keeps its logs in
	if err != nil {
		return ""
	}
	defer func() { _ = file.Close() }()
	lines := bufio.NewScanner(file)
	for lines.Scan() {
		if line := strings.TrimSpace(lines.Text()); line != "" {
			return line
		}
	}
	return ""
}
