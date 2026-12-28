// Package setting is what an agent's folder puts a session's model in the
// CLI's own settings with: the interface `sessions/adapters/agentmodel` asks it
// for, and how a settings file is read and written back.
package setting

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/atomicfile"
)

// Setter writes a session's model into the agent's own settings, one call at
// a time.
type Setter interface {
	SetModel(setting domain.ModelSetting) error
}

// File is an agent's settings file as read, ready to be written back:
// a symlink followed to the file it names (a config kept in a dotfiles
// repository stays a link into it), and the file's own mode kept.
type File struct {
	// Path is the file itself, every symlink on the way followed.
	Path string
	mode fs.FileMode
	// Raw is the file's content, nil when there is no file.
	Raw []byte
}

// Read is the file at path, with no Raw when there is none.
func Read(path string) (File, error) {
	file := File{Path: path, mode: 0o600}
	if target, err := filepath.EvalSymlinks(path); err == nil {
		file.Path = target
	}
	raw, err := os.ReadFile(file.Path) //nolint:gosec // an agent's own settings, where the runner was told they are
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

// Write replaces the file through a temporary one renamed over it, so the
// agent starting at the same moment reads the old file or the new one,
// never half of either.
func (f File) Write(data []byte) error {
	return atomicfile.Write(f.Path, data, f.mode)
}
