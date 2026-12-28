package app

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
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
	crash.Go("keeping a bot's home off the host", func() {
		s.vaultMu.Lock()
		defer s.vaultMu.Unlock()
		ctx, cancel := context.WithTimeout(context.Background(), homeVaultWait)
		defer cancel()
		if err := s.sendHome(ctx, home); err != nil {
			slog.Warn("a bot's home was not kept off the host", "home", home, "error", err)
		}
	})
}

func (s *Service) sendHome(ctx context.Context, home string) error {
	path, done, err := bundlePath()
	if err != nil {
		return err
	}
	defer done()
	dir := filepath.Join(s.workspace, domain.BotsDir, home)
	if err := s.homeRepo.Bundle(ctx, s.homeGitDir(home), dir, path); err != nil {
		return err
	}
	if err := s.vault.Put(ctx, home, path); err != nil {
		return err
	}
	return s.recordKept(home, path)
}

// restoreHome makes the home's history the one Oppenheimer keeps before the
// turn lays it out, so a home that moved here, or came back here, carries on
// from its last host's commit:
//
//   - with no history here, the kept bundle is restored, into a folder of its
//     own renamed into place only once it is whole, so a restore cut short
//     leaves nothing a later turn would take for the home's history;
//   - with history here, the vault is asked with the digest of the bundle
//     this host last sent or restored, and answers "unchanged" while no other
//     host has sent one since. When another host has, and its history is not
//     already in this one, this host's history is stale: it is set aside and
//     the kept one restored, so its next commit cannot replace the newer one.
//
// With nothing kept the home starts new, from the record's seeds. A bundle
// that cannot be had fails the turn of a home with no history here, so a
// home is never started over while its history exists elsewhere.
func (s *Service) restoreHome(ctx context.Context, dir string) error {
	if s.vault == nil || s.homeRepo == nil {
		return nil
	}
	home := filepath.Base(dir)
	gitDir := s.homeGitDir(home)
	restoring := gitDir + ".restoring"
	if err := os.RemoveAll(restoring); err != nil {
		return err
	}
	_, err := os.Stat(filepath.Join(gitDir, "HEAD"))
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	local := err == nil
	known := ""
	if local {
		known = s.keptDigest(home)
	}
	path, done, err := bundlePath()
	if err != nil {
		return err
	}
	defer done()
	getCtx, cancel := context.WithTimeout(ctx, homeVaultWait)
	defer cancel()
	kept, err := s.vault.Get(getCtx, home, path, known)
	switch {
	case err != nil && local:
		// The history here is used; only a home that came back here while
		// the vault cannot answer runs on what this host last had.
		slog.Warn("a bot's home was not checked against the one kept off the host", "home", home, "error", err)
		return nil
	case err != nil:
		return err
	case kept == BotHomeKeptUnchanged:
		return nil
	case kept == BotHomeNotKept:
		if local {
			// A home from before homes were kept, or one the vault lost.
			s.keepHome(home)
		}
		return nil
	}
	aside := ""
	if local {
		newer, err := s.homeRepo.Contains(ctx, gitDir, dir, path)
		if err != nil {
			return err
		}
		if newer {
			s.keepHome(home)
			return nil
		}
		aside = gitDir + ".replaced-" + time.Now().UTC().Format("20060102T150405")
		if err := os.Rename(gitDir, aside); err != nil {
			return err
		}
		slog.Info("a bot's home came back with newer history; this host's is set aside", "home", home, "aside", aside)
	}
	if err := os.MkdirAll(filepath.Dir(gitDir), 0o700); err != nil {
		return err
	}
	if err := s.homeRepo.Restore(ctx, restoring, dir, path, domain.BotHomeGitExclude(), aside); err != nil {
		_ = os.RemoveAll(restoring)
		return err
	}
	if err := os.Rename(restoring, gitDir); err != nil {
		return err
	}
	return s.recordKept(home, path)
}

// keptPath holds the digest of the bundle this host last sent or restored.
func (s *Service) keptPath(home string) string {
	return filepath.Join(s.botState, home, "kept")
}

func (s *Service) keptDigest(home string) string {
	data, err := os.ReadFile(s.keptPath(home))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}

func (s *Service) recordKept(home, bundle string) error {
	digest, err := fileDigest(bundle)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.keptPath(home)), 0o700); err != nil {
		return err
	}
	return os.WriteFile(s.keptPath(home), []byte(digest+"\n"), 0o600)
}

// fileDigest is the bundle's SHA-256, as the control plane names it.
func fileDigest(path string) (string, error) {
	file, err := os.Open(path) //nolint:gosec // a temp file the runner wrote
	if err != nil {
		return "", err
	}
	defer file.Close() //nolint:errcheck // read-only
	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

// bundlePath names a temp file for a bundle; git writes it itself, so the
// file is not left there, and done removes what was written.
func bundlePath() (string, func(), error) {
	file, err := os.CreateTemp("", "oppenheimer-bot-home-*.bundle")
	if err != nil {
		return "", nil, err
	}
	path := file.Name()
	_ = file.Close()
	_ = os.Remove(path)
	return path, func() { _ = os.Remove(path) }, nil
}
