//go:build darwin || linux

package daemon

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

func isRunnerDirectoryRefusal(err error) bool {
	var refused *problem.Error
	return errors.As(err, &refused) && refused.Code == hostdomain.ErrRunnerDirectory.Code
}

// shortTempDir keeps the socket path under the platform's sun_path limit.
func shortTempDir(t *testing.T) string {
	t.Helper()
	dir, err := os.MkdirTemp("", "orl")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	return dir
}

func TestListenTightensALooseRunDirectoryBeforeTheSocketExists(t *testing.T) {
	home := filepath.Join(shortTempDir(t), "home")
	app := &Daemon{Deps: Deps{Homes: personsHomes{}, Paths: layout.Paths{Home: home}}}
	// Created looser than Ensure would, the way an older version or a restored
	// backup might have left it. MkdirAll does not tighten an existing one.
	for _, dir := range []string{home, app.Paths.Run()} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.Chmod(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}

	listener, err := app.listen(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })

	for _, dir := range []string{home, app.Paths.Run()} {
		info, err := os.Stat(dir)
		if err != nil {
			t.Fatal(err)
		}
		if perm := info.Mode().Perm(); perm != 0o700 {
			t.Fatalf("%s is %#o, want 0700", dir, perm)
		}
	}
	info, err := os.Stat(app.Paths.Socket())
	if err != nil {
		t.Fatal(err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Fatalf("socket is %#o, want 0600", perm)
	}
}

func TestListenRefusesASymlinkedRunDirectory(t *testing.T) {
	root := shortTempDir(t)
	home := filepath.Join(root, "home")
	elsewhere := filepath.Join(root, "elsewhere")
	for _, dir := range []string{home, elsewhere} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	app := &Daemon{Deps: Deps{Homes: personsHomes{}, Paths: layout.Paths{Home: home}}}
	if err := os.Symlink(elsewhere, app.Paths.Run()); err != nil {
		t.Fatal(err)
	}

	_, err := app.listen(context.Background())

	if !isRunnerDirectoryRefusal(err) {
		t.Fatalf("want ErrRunnerDirectory, got %v", err)
	}
	if _, statErr := os.Lstat(filepath.Join(elsewhere, "runner.sock")); !os.IsNotExist(statErr) {
		t.Fatalf("a socket was created through the symlink: %v", statErr)
	}
}
