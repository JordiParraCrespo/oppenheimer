//go:build darwin || linux

package logging

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"sync"
)

// Rotation is when a log file is moved aside, and how many are kept.
type Rotation struct {
	// MaxBytes is the size the file is not written past.
	MaxBytes int64
	// Keep is how many files there are in all: the one written to and the
	// older ones beside it, `<path>.1` the newest.
	Keep int
}

// Rotating is stream as a writer that rotates path, the file stream was opened
// on by whoever started this process: a service manager's log. A stream that
// goes anywhere else (a terminal, a pipe, another file) is written as it is,
// and path is left alone, since another process may be writing it.
//
// The stream itself moves to the new file, so what is written past this
// writer (a panic, a stray print) follows it.
func Rotating(stream *os.File, path string, rotation Rotation) (io.Writer, error) {
	ours, size, err := writesTo(stream, path)
	if err != nil {
		return stream, err
	}
	if !ours {
		return stream, nil
	}
	r := &rotating{stream: stream, path: path, rotation: rotation, size: size}
	if size >= rotation.MaxBytes {
		return r, r.rotate()
	}
	return r, nil
}

func writesTo(stream *os.File, path string) (ours bool, size int64, err error) {
	open, err := stream.Stat()
	if err != nil {
		return false, 0, err
	}
	named, err := os.Stat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return false, 0, nil
	}
	if err != nil {
		return false, 0, err
	}
	return named.Mode().IsRegular() && os.SameFile(open, named), named.Size(), nil
}

type rotating struct {
	mu       sync.Mutex
	stream   *os.File
	path     string
	rotation Rotation
	size     int64
}

// Write implements io.Writer. A file that cannot be moved aside is written on:
// a log past its size is worth more than a line lost.
func (r *rotating) Write(line []byte) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.size > 0 && r.size+int64(len(line)) > r.rotation.MaxBytes {
		if err := r.rotate(); err != nil {
			// Tried again a whole file later, not on every line.
			r.size = 0
			n, _ := fmt.Fprintf(r.stream, "the log could not be rotated: %v\n", err)
			r.size += int64(n)
		}
	}
	n, err := r.stream.Write(line)
	r.size += int64(n)
	return n, err
}

// rotate moves the files one place on, the oldest one off the end, and the
// stream to a new one at path.
func (r *rotating) rotate() error {
	for n := r.rotation.Keep - 1; n >= 1; n-- {
		from := r.path
		if n > 1 {
			from = older(r.path, n-1)
		}
		if err := os.Rename(from, older(r.path, n)); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	next, err := os.OpenFile(r.path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	defer func() { _ = next.Close() }()
	if err := redirect(r.stream, next); err != nil {
		return err
	}
	r.size = 0
	return nil
}

func older(path string, n int) string { return fmt.Sprintf("%s.%d", path, n) }
