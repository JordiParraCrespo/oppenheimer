package chat

import "path/filepath"

// SameDirectory is the forms a directory a CLI records may take: as given,
// and with its links resolved, which is how a process finds its own.
func SameDirectory(dir string) map[string]bool {
	forms := map[string]bool{filepath.Clean(dir): true}
	if resolved, err := filepath.EvalSymlinks(dir); err == nil {
		forms[resolved] = true
	}
	return forms
}
