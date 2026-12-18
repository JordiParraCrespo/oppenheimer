package app_test

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

func computerHome(t *testing.T) (*app.Service, string, string) {
	t.Helper()
	workspace := t.TempDir()
	home := filepath.Join(workspace, domain.BotsDir, "ledger")
	for path, content := range map[string]string{
		".oppenheimer/meta.json":           "{}",
		"bin/invoice-report":               "#!/bin/sh\necho report\n",
		"projects/invoices/report.py":      "print('report')\n",
		"projects/invoices/.venv/lib/x.py": "vendored",
		"scratch.noindex/tmp.txt":          "scratch",
		"envs.noindex/invoices/lib.py":     "installed",
		"files/logo.png":                   "\x89PNG\x00\x00",
		"files/big.txt":                    strings.Repeat("é", 40),
	} {
		full := filepath.Join(home, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	secret := filepath.Join(workspace, "secret.txt")
	if err := os.WriteFile(secret, []byte("the host's own"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(secret, filepath.Join(home, "files", "out")); err != nil {
		t.Fatal(err)
	}
	return app.New(app.Options{Prober: fake.New(), WorkspaceRoot: workspace, BotState: t.TempDir()}), home, secret
}

// The tab lists what the bot made, not what it installed or scribbled: a
// project's virtualenv, the scratch folder, the installed environments and
// the runner's own `.oppenheimer`
// are left out. Breaks when the walk lists them, which buries the programs
// under thousands of vendored files and spends the entry cap on them.
func TestTheComputerTabListsWhatTheBotMadeAndNotItsVendoredFiles(t *testing.T) {
	service, _, _ := computerHome(t)
	view, err := service.BotComputer("ledger", 100, 10)
	if err != nil {
		t.Fatal(err)
	}
	var paths []string
	for _, entry := range view.Entries {
		paths = append(paths, entry.Path)
	}
	got := strings.Join(paths, " ")
	for _, want := range []string{"bin/", "bin/invoice-report", "projects/invoices/report.py", "files/logo.png"} {
		if !strings.Contains(got, want) {
			t.Errorf("the listing has no %s: %s", want, got)
		}
	}
	for _, unwanted := range []string{".venv", "scratch.noindex", "envs.noindex", ".oppenheimer"} {
		if strings.Contains(got, unwanted) {
			t.Errorf("the listing shows %s: %s", unwanted, got)
		}
	}
	if !view.LaidOut || view.Truncated {
		t.Errorf("laid out %v, truncated %v", view.LaidOut, view.Truncated)
	}
	small, _ := service.BotComputer("ledger", 2, 10)
	if len(small.Entries) != 2 || !small.Truncated {
		t.Errorf("past the cap the listing has %d entries, truncated %v", len(small.Entries), small.Truncated)
	}
}

// A read stays inside the home: `..` and a link pointing out are refused
// like a missing file, so the tab cannot show the host's own files. A
// picture is not sent as text, and a cut never splits a character.
func TestTheComputerTabReadsOnlyTheHomesOwnFiles(t *testing.T) {
	service, _, _ := computerHome(t)
	for _, path := range []string{"../secret.txt", "files/out", "bin", "/", "nothing.txt"} {
		if _, err := service.BotComputerFile("ledger", path, 1000); !errors.Is(err, domain.ErrBotComputerNoFile) {
			t.Errorf("reading %q answered %v, want no such file", path, err)
		}
	}
	file, err := service.BotComputerFile("ledger", "bin/invoice-report", 1000)
	if err != nil || file.Text != "#!/bin/sh\necho report\n" || file.Binary {
		t.Errorf("the program read as %+v, %v", file, err)
	}
	picture, _ := service.BotComputerFile("ledger", "files/logo.png", 1000)
	if !picture.Binary || picture.Text != "" {
		t.Errorf("a picture read as text: %+v", picture)
	}
	cut, _ := service.BotComputerFile("ledger", "files/big.txt", 7)
	if !cut.Truncated || cut.Text != "ééé" || cut.Binary {
		t.Errorf("a cut through a character read as %+v", cut)
	}
}

// A home not laid out yet is said so, not listed as empty.
func TestAHomeNotLaidOutIsSaidSo(t *testing.T) {
	service := app.New(app.Options{Prober: fake.New(), WorkspaceRoot: t.TempDir(), BotState: t.TempDir()})
	view, err := service.BotComputer("ledger", 100, 10)
	if err != nil || view.LaidOut {
		t.Fatalf("a home never laid out answered %+v, %v", view, err)
	}
}

// What the wire could not carry or the tab could not read back is left out,
// and the view says it is incomplete: a path past the wire's 1,024
// characters (which would drop the whole view), a name that is not UTF-8,
// and a pipe, which a read would block on, holding the host's tab for every
// bot behind it. Opening a pipe by its path is refused at once.
func TestTheComputerTabLeavesOutWhatItCouldNotShow(t *testing.T) {
	service, home, _ := computerHome(t)
	long := filepath.Join(home, "files", strings.Repeat("d", 200), strings.Repeat("e", 200), strings.Repeat("f", 200), strings.Repeat("g", 200), strings.Repeat("h", 200), strings.Repeat("i", 200))
	if err := os.MkdirAll(long, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(long, "deep.txt"), []byte("deep"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, "files", "bad\xffname.txt"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := syscall.Mkfifo(filepath.Join(home, "files", "pipe"), 0o600); err != nil {
		t.Fatal(err)
	}
	view, err := service.BotComputer("ledger", 100, 10)
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range view.Entries {
		if len(entry.Path) >= domain.BotComputerPathMax || strings.Contains(entry.Path, "pipe") || strings.Contains(entry.Path, "bad") {
			t.Errorf("the listing shows %q", entry.Path)
		}
	}
	if !view.Truncated {
		t.Error("a listing that left paths out does not say it is incomplete")
	}
	done := make(chan error, 1)
	go func() {
		_, err := service.BotComputerFile("ledger", "files/pipe", 1000)
		done <- err
	}()
	select {
	case err := <-done:
		if !errors.Is(err, domain.ErrBotComputerNoFile) {
			t.Errorf("reading a pipe answered %v, want no such file", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("reading a pipe blocked")
	}
}

// A job the host does not hold is no such file, the 404 the API documents,
// not a failure of the host.
func TestTheLogOfAJobTheHostDoesNotHoldIsNoFile(t *testing.T) {
	service, _, _ := computerHome(t)
	if _, err := service.BotComputerJobLog("ledger", "j0123456789ab", 1000); !errors.Is(err, domain.ErrBotComputerNoFile) {
		t.Errorf("an unknown job's log answered %v, want no such file", err)
	}
}
