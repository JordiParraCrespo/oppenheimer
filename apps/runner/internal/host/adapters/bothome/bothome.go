// Package bothome is app.BotHomes on disk: a bot's own folder under the
// workspaces' `bots/`, laid out as its home (domain.BotHomeFolders, a marker,
// a README.md and an AGENTS.md) the way the work folder lays out a session's.
package bothome

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

var _ app.BotHomes = (*Disk)(nil)

const (
	markerDir  = ".oppenheimer"
	markerFile = "meta.json"
	readme     = "README.md"
	agents     = "AGENTS.md"
	// header opens each guide this package writes; a file without it is the
	// bot's or the person's and is never overwritten.
	header = "<!-- Written by the Oppenheimer runner and rewritten whenever the bot's home is prepared: edits here are lost. -->"
)

// ErrNotThisBots is a folder whose marker names another bot, or something that
// is not a bot's home at all.
var ErrNotThisBots = errors.New("the folder's marker names something else")

// Meta is the marker of a bot's home.
type Meta struct {
	Kind      string     `json:"kind"`
	ID        string     `json:"id"`
	CreatedAt *time.Time `json:"createdAt,omitempty"`
}

// Disk lays bot homes out on the local disk.
type Disk struct {
	// Now stamps a new marker; nil is time.Now.
	Now func() time.Time
}

// Prepare implements app.BotHomes. Each step leaves what is already there: a
// folder made before homes had a layout (only the commands' leftovers in it)
// gets its marker, its folders and its guides around what it holds.
func (d Disk) Prepare(dir, bot string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return fmt.Errorf("make %s: %w", dir, err)
	}
	if err := d.mark(dir, bot); err != nil {
		return err
	}
	for _, folder := range domain.BotHomeFolders {
		path := filepath.Join(dir, folder)
		if err := os.MkdirAll(path, 0o700); err != nil {
			return fmt.Errorf("make %s: %w", path, err)
		}
	}
	if err := writeGuide(filepath.Join(dir, readme), domain.BotHomeReadme(bot)); err != nil {
		return err
	}
	return writeGuide(filepath.Join(dir, agents), domain.BotHomeAgents())
}

func (d Disk) mark(dir, bot string) error {
	path := filepath.Join(dir, markerDir, markerFile)
	data, err := os.ReadFile(path)
	switch {
	case err == nil:
		var found Meta
		if json.Unmarshal(data, &found) != nil || found.Kind != domain.BotHomeKind || found.ID != bot {
			return fmt.Errorf("%s: %w", dir, ErrNotThisBots)
		}
		return nil
	case !errors.Is(err, fs.ErrNotExist):
		return fmt.Errorf("read %s: %w", path, err)
	}
	now := time.Now
	if d.Now != nil {
		now = d.Now
	}
	created := now().UTC()
	data, err = json.Marshal(Meta{Kind: domain.BotHomeKind, ID: bot, CreatedAt: &created})
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return fmt.Errorf("make %s: %w", filepath.Dir(path), err)
	}
	return writeAtomic(path, append(data, '\n'))
}

// writeGuide writes a guide unless a file the runner did not write is there,
// and leaves an unchanged one untouched.
func writeGuide(path, content string) error {
	want := []byte(header + "\n\n" + content)
	have, err := os.ReadFile(path)
	switch {
	case err == nil:
		if bytes.Equal(have, want) || !ours(have) {
			return nil
		}
	case !errors.Is(err, fs.ErrNotExist):
		return fmt.Errorf("read %s: %w", path, err)
	}
	return writeAtomic(path, want)
}

func ours(data []byte) bool {
	line, _, _ := bufio.NewReader(bytes.NewReader(data)).ReadLine()
	return string(line) == header
}

// writeAtomic writes through a temporary file renamed over path, so a reader
// never sees half a file.
func writeAtomic(path string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+".*")
	if err != nil {
		return fmt.Errorf("write %s: %w", path, err)
	}
	defer func() { _ = os.Remove(tmp.Name()) }()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("write %s: %w", path, err)
	}
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("write %s: %w", path, err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("write %s: %w", path, err)
	}
	if err := os.Rename(tmp.Name(), path); err != nil {
		return fmt.Errorf("write %s: %w", path, err)
	}
	return nil
}
