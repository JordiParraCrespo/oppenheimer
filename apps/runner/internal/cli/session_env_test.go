package cli

import (
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A folder session's folder is the person's, and so is its git: its shell is
// not pointed at the runner's credential helper, which would hand a session
// token to whatever repository the folder is. A worktree session's is.
func TestOnlyAWorktreeSessionsShellAsksTheRunnerForCredentials(t *testing.T) {
	paths := layout.Paths{Home: t.TempDir()}
	folder := sessionEnv(paths, sessionsdomain.Session{ID: "s1", Place: sessionsdomain.PlaceFolder, Folder: "/home/jordi/code"})
	worktree := sessionEnv(paths, sessionsdomain.Session{ID: "s2", Place: sessionsdomain.PlaceWorktree, Repo: "jordi/oppenheimer"})

	if folder["OPPENHEIMER_SESSION"] != "s1" || folder["OPPENHEIMER_SOCKET"] != paths.Socket() {
		t.Fatalf("folder env = %v", folder)
	}
	for key := range folder {
		if strings.HasPrefix(key, "GIT_") || key == "OPPENHEIMER_REPO" {
			t.Fatalf("a folder session's shell carries %s", key)
		}
	}
	if worktree["GIT_CONFIG_KEY_0"] != "credential.https://github.com.helper" || worktree["OPPENHEIMER_REPO"] != "jordi/oppenheimer" {
		t.Fatalf("worktree env = %v", worktree)
	}
}
