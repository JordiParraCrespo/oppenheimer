package cli

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// Workspaces prints where sessions live and why, or moves them to dir.
func (a *App) Workspaces(ctx context.Context, out io.Writer, dir string) error {
	p := newPrinter(out)
	if dir == "" {
		p.printf("%s (%s)\n", a.Paths.Workspaces, a.Paths.WorkspacesSource)
		return p.err
	}
	chosen, warnings, err := layout.ChooseWorkspaces(dir, a.Paths)
	if err != nil {
		return err
	}
	for _, warning := range warnings {
		p.printf("%s %s\n", p.look().Label("warn", "warning:"), warning)
	}
	if err := a.moveWorkspaces(ctx, p, chosen); err != nil {
		return err
	}
	return p.err
}

// moveWorkspaces points new sessions at dir. It moves nothing: every session
// whose folder is still on disk under the old work folder has to be closed
// first, because git wrote that directory's absolute path into each worktree
// and tmux may be running in it. Closing a session removes its folder, so the
// question is asked of the disk, not of the session's state: a close that kept
// the worktree still holds it, and a session whose folder is gone does not. A
// folder session runs in a folder of the person's, which nothing here moves.
// The old directory, its stores included, is left for the user to delete.
func (a *App) moveWorkspaces(ctx context.Context, p *printer, dir string) error {
	if a.Paths.WorkspacesSource == "env" {
		return hostdomain.ErrWorkspaces.WithDetail(
			"%s is set, and it wins over a saved directory; unset it to choose one here", layout.EnvWorkspaces)
	}
	if dir == a.Paths.Workspaces {
		p.printf("sessions already live in %s\n", dir)
		return nil
	}
	var held []string
	for _, session := range a.Sessions.List() {
		under := hasCheckoutUnder(a.Paths.Workspaces, session.Dir)
		for _, checkout := range session.Checkouts() {
			under = under || hasCheckoutUnder(a.Paths.Workspaces, checkout.Worktree)
		}
		if under {
			held = append(held, session.ID)
		}
	}
	if len(held) > 0 {
		return problem.ErrConflict.WithDetail(
			"%d session(s) still have checkouts in %s (%s); close them with `%s sessions close <id>` before moving where sessions live",
			len(held), a.Paths.Workspaces, strings.Join(held, ", "), binaryName())
	}
	if _, err := a.Pairing.SetWorkspaces(dir); err != nil {
		return err
	}
	p.printf("sessions will live in %s; %s is left as it is\n", dir, a.Paths.Workspaces)
	// The daemon reads the directory once, at start.
	if status, err := a.Service.Status(ctx); err == nil && status.Running {
		if err := a.Service.Restart(ctx); err != nil {
			return err
		}
		p.println("service restarted to pick it up")
	}
	return nil
}

// hasCheckoutUnder reports whether worktree, a session's folder or its
// checkout, is a directory on disk inside dir.
func hasCheckoutUnder(dir, worktree string) bool {
	if worktree == "" {
		return false
	}
	rel, err := filepath.Rel(dir, worktree)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return false
	}
	info, err := os.Stat(worktree)
	return err == nil && info.IsDir()
}
