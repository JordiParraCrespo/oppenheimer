package bothome_test

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/bothome"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// A bot's folder made before homes had a layout keeps everything a command
// left in it, a guide the bot wrote itself is not overwritten, and the home
// gains its marker, its folders and the runner's guide around them.
func TestAnOlderFolderBecomesAHomeWithoutLosingWhatItHeld(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "bots", "juno")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	write(t, filepath.Join(dir, "report.csv"), "a,b\n")
	write(t, filepath.Join(dir, "README.md"), "my own readme\n")

	if err := (bothome.Disk{}).Prepare(dir, "juno"); err != nil {
		t.Fatal(err)
	}

	if got := read(t, filepath.Join(dir, "report.csv")); got != "a,b\n" {
		t.Errorf("report.csv = %q, want what the command left", got)
	}
	if got := read(t, filepath.Join(dir, "README.md")); got != "my own readme\n" {
		t.Errorf("README.md was overwritten: %q", got)
	}
	if got := read(t, filepath.Join(dir, "AGENTS.md")); !strings.Contains(got, "`scripts/`") {
		t.Errorf("AGENTS.md does not say where scripts go:\n%s", got)
	}
	for _, folder := range domain.BotHomeFolders {
		if info, err := os.Stat(filepath.Join(dir, folder)); err != nil || !info.IsDir() {
			t.Errorf("%s/ was not made: %v", folder, err)
		}
	}
	if got := read(t, filepath.Join(dir, ".oppenheimer", "meta.json")); !strings.Contains(got, `"kind":"bot","id":"juno"`) {
		t.Errorf("marker = %s", got)
	}
}

// A second prepare leaves the bot's own files in its folders as they are, and
// a stale guide the runner wrote is brought up to date.
func TestPreparingAgainKeepsTheBotsFilesAndRefreshesItsGuide(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "juno")
	homes := bothome.Disk{}
	if err := homes.Prepare(dir, "juno"); err != nil {
		t.Fatal(err)
	}
	script := filepath.Join(dir, "scripts", "invoices.sh")
	write(t, script, "#!/bin/sh\n# totals this month's invoices\n")
	agents := filepath.Join(dir, "AGENTS.md")
	write(t, agents, read(t, agents)+"stale line\n")

	if err := homes.Prepare(dir, "juno"); err != nil {
		t.Fatal(err)
	}
	if got := read(t, script); !strings.Contains(got, "totals") {
		t.Errorf("the bot's script changed: %q", got)
	}
	if strings.Contains(read(t, agents), "stale line") {
		t.Error("the runner's AGENTS.md was not rewritten")
	}
}

// A folder marked as another bot's, or as a session's, is never taken over:
// its owner's files would be read and written by the wrong bot.
func TestAFolderMarkedForSomethingElseIsRefused(t *testing.T) {
	for _, marker := range []string{`{"kind":"bot","id":"wren"}`, `{"kind":"session","id":"juno"}`, `not json`} {
		dir := t.TempDir()
		write(t, filepath.Join(dir, ".oppenheimer", "meta.json"), marker)
		err := (bothome.Disk{}).Prepare(dir, "juno")
		if !errors.Is(err, bothome.ErrNotThisBots) {
			t.Errorf("marker %s: err = %v, want ErrNotThisBots", marker, err)
		}
		if _, statErr := os.Stat(filepath.Join(dir, "AGENTS.md")); statErr == nil {
			t.Errorf("marker %s: a guide was written into a folder that is not the bot's", marker)
		}
	}
}

func write(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func read(t *testing.T, path string) string {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}
