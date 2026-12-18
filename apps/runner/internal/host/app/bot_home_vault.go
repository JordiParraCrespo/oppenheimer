package app

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// homeVaultWait bounds one bundle's trip to or from the control plane.
const homeVaultWait = 2 * time.Minute

// keepHome sends the home's history to the vault after a commit, in the
// background: a home moves with what it held at its last commit. A failure is
// logged and the next commit sends it again; the turn never waits on it.
func (s *Service) keepHome(home string) {
	if s.vault == nil || s.homeRepo == nil {
		return
	}
	go func() {
		s.vaultMu.Lock()
		defer s.vaultMu.Unlock()
		ctx, cancel := context.WithTimeout(context.Background(), homeVaultWait)
		defer cancel()
		if err := s.sendHome(ctx, home); err != nil {
			slog.Warn("a bot's home was not kept off the host", "home", home, "error", err)
		}
	}()
}

func (s *Service) sendHome(ctx context.Context, home string) error {
	file, err := os.CreateTemp("", "oppenheimer-bot-home-*.bundle")
	if err != nil {
		return err
	}
	path := file.Name()
	_ = file.Close()
	defer func() { _ = os.Remove(path) }()
	// git writes the bundle itself; the empty file is only its name.
	_ = os.Remove(path)
	dir := filepath.Join(s.workspace, domain.BotsDir, home)
	if err := s.homeRepo.Bundle(ctx, s.homeGitDir(home), dir, path); err != nil {
		return err
	}
	return s.vault.Put(ctx, home, path)
}

// restoreHome lays a home out from the vault's bundle when this host has no
// history for it yet: the home moved here, or its folder was lost. With no
// bundle kept the home starts new, from the record's seeds. A bundle that
// cannot be had or used fails the turn, so a home is never started over on
// top of one that exists elsewhere.
func (s *Service) restoreHome(ctx context.Context, dir string) error {
	if s.vault == nil || s.homeRepo == nil {
		return nil
	}
	home := filepath.Base(dir)
	gitDir := s.homeGitDir(home)
	if _, err := os.Stat(filepath.Join(gitDir, "HEAD")); !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	file, err := os.CreateTemp("", "oppenheimer-bot-home-*.bundle")
	if err != nil {
		return err
	}
	path := file.Name()
	_ = file.Close()
	defer func() { _ = os.Remove(path) }()
	getCtx, cancel := context.WithTimeout(ctx, homeVaultWait)
	defer cancel()
	kept, err := s.vault.Get(getCtx, home, path)
	if err != nil || !kept {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(gitDir), 0o700); err != nil {
		return err
	}
	return s.homeRepo.Restore(ctx, gitDir, dir, path, domain.BotHomeGitExclude())
}
