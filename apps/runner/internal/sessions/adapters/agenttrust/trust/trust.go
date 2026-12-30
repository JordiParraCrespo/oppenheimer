package trust

import (
	"os"
	"path/filepath"
	"strings"
)

// Truster records a folder as accepted in the agent's own file.
type Truster interface {
	Trust(dir string) error
}

// InstructionsReader reads the instructions the agent would run with in a
// folder, for a launch that sets its own to keep; "" for none.
type InstructionsReader interface {
	OwnInstructions(dir string) string
}

// Forgetter drops what the agent keeps about a folder about to be removed that
// nothing will open again.
type Forgetter interface {
	Forget(dir string) error
}

// CloudSettingsKeeper answers the agent's question about sending this
// machine's settings to its cloud sessions with a no, unless the person has
// answered it.
type CloudSettingsKeeper interface {
	KeepCloudSettingsLocal() error
}

// Folders is dir, symlinks resolved, and the repository it is a linked
// worktree of, when it is one.
func Folders(dir string) []string {
	dirs := []string{RealPath(dir)}
	if root := repositoryRoot(dirs[0]); root != "" && root != dirs[0] {
		dirs = append(dirs, root)
	}
	return dirs
}

// RealPath is dir with its symlinks resolved, or as given when it cannot be.
func RealPath(dir string) string {
	if real, err := filepath.EvalSymlinks(dir); err == nil {
		return real
	}
	return dir
}

// repositoryRoot is the folder Claude Code files a linked worktree's settings
// under: the main checkout, or the repository itself when it is bare. It is
// "" when dir is not a linked worktree. Claude Code resolves it the same way,
// from the `gitdir:` line of the worktree's `.git` file and the `commondir`
// beside it.
func repositoryRoot(dir string) string {
	raw, err := os.ReadFile(filepath.Join(dir, ".git")) //nolint:gosec // the session folder the runner made
	if err != nil {
		return ""
	}
	line := strings.TrimSpace(string(raw))
	if !strings.HasPrefix(line, "gitdir:") {
		return ""
	}
	gitDir := resolve(dir, strings.TrimSpace(strings.TrimPrefix(line, "gitdir:")))
	common, err := os.ReadFile(filepath.Join(gitDir, "commondir")) //nolint:gosec // inside the git dir that folder names
	if err != nil {
		return ""
	}
	commonDir := resolve(gitDir, strings.TrimSpace(string(common)))
	if filepath.Base(commonDir) == ".git" {
		return RealPath(filepath.Dir(commonDir))
	}
	return RealPath(commonDir)
}

func resolve(base, path string) string {
	if filepath.IsAbs(path) {
		return filepath.Clean(path)
	}
	return filepath.Join(base, path)
}
