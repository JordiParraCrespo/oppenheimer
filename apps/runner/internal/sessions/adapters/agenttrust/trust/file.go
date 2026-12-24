// Package trust is what an agent's folder answers the CLI's "do you trust the
// files in this folder?" with: the interfaces `sessions/adapters/agenttrust`
// asks it for, and how the CLI's own files are read and written back.
package trust

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/atomicfile"
)

// File is an agent's config or state file as the runner reads it, ready
// to be written back. Every agent's file goes through it, so they share one
// policy:
//   - a symlink is followed to the file it names, even one that does not
//     exist yet, and that file is written, so a config kept in a dotfiles
//     repository stays a link into it;
//   - the file keeps its mode, and a new one is 0600;
//   - the write is a temporary file renamed over the old one, so a CLI
//     starting at the same moment reads the old file or the new one, never
//     half of either.
type File struct {
	// Path is the file itself, every symlink on the way followed.
	Path string
	mode fs.FileMode
	// Raw is the file's content, nil when there is no file yet.
	Raw []byte
}

// Read is the file at path, or an empty one to write when there is none.
func Read(path string) (File, error) {
	file := File{Path: linkTarget(path), mode: 0o600}
	raw, err := os.ReadFile(file.Path) //nolint:gosec // an agent's own config, where the runner was told it is
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return file, nil
	case err != nil:
		return file, err
	}
	if info, err := os.Stat(file.Path); err == nil {
		file.mode = info.Mode().Perm()
	}
	file.Raw = raw
	return file, nil
}

// Write replaces the file with data.
func (f File) Write(data []byte) error {
	if err := os.MkdirAll(filepath.Dir(f.Path), 0o700); err != nil {
		return err
	}
	return atomicfile.Write(f.Path, data, f.mode)
}

// linkTarget is the file path names once every symlink on it is followed,
// whether or not that file exists yet.
func linkTarget(path string) string {
	for range 40 {
		target, err := os.Readlink(path)
		if err != nil {
			return path
		}
		if !filepath.IsAbs(target) {
			target = filepath.Join(filepath.Dir(path), target)
		}
		path = target
	}
	return path
}
