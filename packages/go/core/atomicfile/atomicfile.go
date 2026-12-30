// Package atomicfile replaces a file whole: whoever reads it finds the old
// content or the new one, never half of either, and never nothing.
package atomicfile

import (
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Write replaces path with data, in mode, and flushes data to disk before it
// takes path's name. Without the flush a power cut can keep the rename and
// lose the content, which leaves an empty file where the old one was. The
// folder must exist. A symlink at path is replaced, not followed: resolve it
// first to write the file it names.
//
// The temporary file is hidden and beside path (`.<name>.*`), so a listing
// of the folder that skips dotfiles never takes it for a real one.
func Write(path string, data []byte, mode fs.FileMode) error {
	return write(path, data, mode, true)
}

// WriteUnflushed is Write without the flush, for what is written again within
// seconds and is worth nothing after a reboot (a program's live status), and
// for a copy made again from files that are flushed. A
// flush can take tens of milliseconds and slows every other write to the disk.
func WriteUnflushed(path string, data []byte, mode fs.FileMode) error {
	return write(path, data, mode, false)
}

// SetAside moves a file that could not be read out of the way, whole, and
// returns where it is kept: `<path>.damaged-<time>`. What is written at path
// next then replaces nothing.
func SetAside(path string) (kept string, err error) {
	kept = path + asideMark + time.Now().UTC().Format(asideStamp)
	return kept, os.Rename(path, kept)
}

const (
	asideMark  = ".damaged-"
	asideStamp = "20060102T150405.000000000Z"
)

// SetAsideAt is when SetAside moved the file now called name, and whether it
// did. The file's own time is of its last write, which may be long before.
func SetAsideAt(name string) (time.Time, bool) {
	_, stamp, found := strings.Cut(filepath.Base(name), asideMark)
	if !found {
		return time.Time{}, false
	}
	at, err := time.Parse(asideStamp, stamp)
	return at, err == nil
}

func write(path string, data []byte, mode fs.FileMode, flush bool) (err error) {
	tmp, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+".*")
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = tmp.Close()
			_ = os.Remove(tmp.Name())
		}
	}()
	if err := tmp.Chmod(mode); err != nil {
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		return err
	}
	if flush {
		if err := tmp.Sync(); err != nil {
			return err
		}
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}
