package agentmodel

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
)

// settingsFile is an agent's settings file as read, ready to be written back:
// a symlink followed to the file it names (a config kept in a dotfiles
// repository stays a link into it), and the file's own mode kept.
type settingsFile struct {
	path string
	mode fs.FileMode
	// raw is the file's content, nil when there is no file.
	raw []byte
}

func readFile(path string) (settingsFile, error) {
	file := settingsFile{path: path, mode: 0o600}
	if target, err := filepath.EvalSymlinks(path); err == nil {
		file.path = target
	}
	raw, err := os.ReadFile(file.path) //nolint:gosec // an agent's own settings, where the runner was told they are
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return file, nil
	case err != nil:
		return file, err
	}
	if info, err := os.Stat(file.path); err == nil {
		file.mode = info.Mode().Perm()
	}
	file.raw = raw
	return file, nil
}

// write replaces the file through a temporary one renamed over it, so the
// agent starting at the same moment reads the old file or the new one,
// never half of either.
func (f settingsFile) write(data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(f.path), filepath.Base(f.path)+".oppenheimer-*")
	if err != nil {
		return err
	}
	// After the rename there is nothing left at the temporary name.
	defer func() { _ = os.Remove(tmp.Name()) }()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Chmod(f.mode); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), f.path)
}
