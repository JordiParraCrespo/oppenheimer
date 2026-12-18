package system_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/system"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// A home moves with its history. After each commit its host keeps the home's
// git off the host; the next host to lay the home out with no history of its
// own restores it from there, before it seeds anything. So the bot finds the
// program it wrote, the documents as it left them and its commits, not a new
// home started from the record. Breaks when the bundle is not sent after a
// commit, when a restore is seeded over (the record's soul replacing the
// bot's), or when a vault that cannot answer lets the home start over. Needs
// git 2.28 or later.
func TestAHomeMovesToANewHostWithItsHistory(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git 2.28 or later is not installed")
	}
	vault := &memVault{kept: map[string][]byte{}}
	files := &domain.BotHomeFiles{
		Bot:    domain.BotHomeIdentity{ID: "b0a1c2d3-0000-4000-8000-000000000009", Name: "Juno", WorkspaceID: "org-1"},
		Manual: "# Manual", TurnID: "turn-1", Seeds: map[string]string{"SOUL.md": "the record's soul"},
	}
	turn := domain.BotTurnRequest{Home: "b0a1c2d3-0000-4000-8000-000000000009", Message: "go", Model: "m", HomeFiles: files}

	first, _ := hostWith(t, vault, func(dir string) {
		write(t, filepath.Join(dir, "projects/invoices/report.py"), "print('report')")
		write(t, filepath.Join(dir, "SOUL.md"), "the soul as the bot left it")
	})
	if _, err := first.BotTurn(context.Background(), turn, func(string) {}); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(10 * time.Second)
	for !vault.has(turn.Home) {
		if time.Now().After(deadline) {
			t.Fatal("the first host kept no bundle after its commit")
		}
		time.Sleep(20 * time.Millisecond)
	}

	second, workspace := hostWith(t, vault, func(string) {})
	next := turn
	nextFiles := *files
	nextFiles.TurnID = "turn-2"
	next.HomeFiles = &nextFiles
	if _, err := second.BotTurn(context.Background(), next, func(string) {}); err != nil {
		t.Fatal(err)
	}
	home := filepath.Join(workspace, domain.BotsDir, turn.Home)
	if got := read(t, filepath.Join(home, "projects/invoices/report.py")); got != "print('report')" {
		t.Errorf("the program on the new host is %q", got)
	}
	if got := read(t, filepath.Join(home, "SOUL.md")); got != "the soul as the bot left it" {
		t.Errorf("SOUL.md on the new host is %q, want the bot's", got)
	}
}

// A vault that cannot answer fails the turn rather than start the home over
// on a host that has none of it.
func TestAHomeIsNotStartedOverWhenItsBundleCannotBeHad(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git 2.28 or later is not installed")
	}
	vault := &memVault{kept: map[string][]byte{}, broken: true}
	svc, workspace := hostWith(t, vault, func(string) { t.Error("the turn ran") })
	turn := domain.BotTurnRequest{Home: "juno", Message: "go", Model: "m", HomeFiles: &domain.BotHomeFiles{
		Bot: domain.BotHomeIdentity{ID: "juno", Name: "Juno"}, TurnID: "t", Seeds: map[string]string{"SOUL.md": "seed"},
	}}
	if _, err := svc.BotTurn(context.Background(), turn, func(string) {}); err == nil {
		t.Fatal("the turn ran on a home it could not restore")
	}
	if _, err := os.Stat(filepath.Join(workspace, domain.BotsDir, "juno", "SOUL.md")); !errors.Is(err, os.ErrNotExist) {
		t.Error("the home was seeded anyway")
	}
}

func hostWith(t *testing.T, vault app.BotHomeVault, bot func(dir string)) (*app.Service, string) {
	t.Helper()
	workspace := t.TempDir()
	return app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: fullPolicy{},
		BotTurns:  botWrites(bot),
		AgentPath: func(context.Context, string) (string, error) { return "/opt/claude", nil },
		BotHomes:  system.BotHomeGit{}, BotState: t.TempDir(), BotHomeVault: vault,
	}), workspace
}

type fullPolicy struct{}

func (fullPolicy) Load() (domain.ExecPolicy, error) {
	return domain.ExecPolicy{Mode: domain.ExecFull}, nil
}
func (fullPolicy) Save(domain.ExecPolicy) error { return nil }

// botWrites stands in for Claude Code: the turn writes in its home.
type botWrites func(dir string)

func (b botWrites) Run(_ context.Context, proc domain.BotTurnProcess, _ func(string)) (domain.BotTurnEnd, error) {
	b(proc.Dir)
	return domain.BotTurnEnd{}, nil
}

type memVault struct {
	mu      sync.Mutex
	kept    map[string][]byte
	broken  bool
	corrupt bool
}

func (v *memVault) Put(_ context.Context, home, path string) error {
	data, err := os.ReadFile(path) //nolint:gosec // the test's own temp file
	if err != nil {
		return err
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	v.kept[home] = data
	return nil
}

func (v *memVault) Get(_ context.Context, home, path, known string) (app.BotHomeKept, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.broken {
		return app.BotHomeNotKept, errors.New("the control plane is unreachable")
	}
	data, ok := v.kept[home]
	if !ok {
		return app.BotHomeNotKept, nil
	}
	sum := sha256.Sum256(data)
	if hex.EncodeToString(sum[:]) == known {
		return app.BotHomeKeptUnchanged, nil
	}
	if v.corrupt {
		data = data[:len(data)/2]
	}
	return app.BotHomeKeptFetched, os.WriteFile(path, data, 0o600)
}

func (v *memVault) has(home string) bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	return len(v.kept[home]) > 0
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
	data, err := os.ReadFile(path) //nolint:gosec // the test's own temp folder
	if err != nil {
		t.Fatal(err)
	}
	return strings.TrimSpace(string(data))
}

// A restore cut short (a bundle cut off on the way) fails its turn and
// leaves no history behind: the next turn restores the home whole. Breaks
// when the restore's half-made repository is taken for the home's history,
// which would start the home over and send that new start up over the
// history the vault keeps.
func TestARestoreCutShortIsTriedAgainOnTheNextTurn(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git 2.28 or later is not installed")
	}
	vault := &memVault{kept: map[string][]byte{}}
	turn := movingTurn("turn-1")
	first, _ := hostWith(t, vault, func(dir string) {
		write(t, filepath.Join(dir, "bin/report"), "v1")
	})
	if _, err := first.BotTurn(context.Background(), turn, func(string) {}); err != nil {
		t.Fatal(err)
	}
	waitKept(t, vault, turn.Home, nil)

	vault.setCorrupt(true)
	second, workspace := hostWith(t, vault, func(string) {})
	if _, err := second.BotTurn(context.Background(), movingTurn("turn-2"), func(string) {}); err == nil {
		t.Fatal("a turn ran on a home restored from half a bundle")
	}
	vault.setCorrupt(false)
	if _, err := second.BotTurn(context.Background(), movingTurn("turn-3"), func(string) {}); err != nil {
		t.Fatal(err)
	}
	if got := read(t, filepath.Join(workspace, domain.BotsDir, turn.Home, "bin/report")); got != "v1" {
		t.Errorf("after a restore cut short the home holds %q, want the program it moved with", got)
	}
}

// A home that comes back to a host it lived on carries on from the history
// it made elsewhere, not from what that host had: a file it changed there
// is as it left it, and a file it deleted there stays deleted. Breaks when
// the host's own older history is taken as the home's, which would also
// send it up over the newer one the vault keeps, or when a file the host's
// old history tracked survives the restore, which the next commit would
// bring back.
func TestAHomeThatComesBackCarriesOnFromWhereItWent(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git 2.28 or later is not installed")
	}
	vault := &memVault{kept: map[string][]byte{}}
	turn := movingTurn("turn-1")
	first, workspace := hostWith(t, vault, func(dir string) {
		if _, err := os.Stat(filepath.Join(dir, "bin/report")); errors.Is(err, os.ErrNotExist) {
			write(t, filepath.Join(dir, "bin/report"), "v1")
			write(t, filepath.Join(dir, "memory/old/draft.md"), "a draft")
		}
	})
	if _, err := first.BotTurn(context.Background(), turn, func(string) {}); err != nil {
		t.Fatal(err)
	}
	firstKept := waitKept(t, vault, turn.Home, nil)

	second, _ := hostWith(t, vault, func(dir string) {
		write(t, filepath.Join(dir, "bin/report"), "v2")
		if err := os.Remove(filepath.Join(dir, "memory/old/draft.md")); err != nil {
			t.Error(err)
		}
	})
	if _, err := second.BotTurn(context.Background(), movingTurn("turn-2"), func(string) {}); err != nil {
		t.Fatal(err)
	}
	waitKept(t, vault, turn.Home, firstKept)

	if _, err := first.BotTurn(context.Background(), movingTurn("turn-3"), func(string) {}); err != nil {
		t.Fatal(err)
	}
	if got := read(t, filepath.Join(workspace, domain.BotsDir, turn.Home, "bin/report")); got != "v2" {
		t.Errorf("the home came back holding %q, want what it made on the other host", got)
	}
	if _, err := os.Stat(filepath.Join(workspace, domain.BotsDir, turn.Home, "memory/old/draft.md")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("a file deleted on the other host came back: %v", err)
	}
}

func movingTurn(id string) domain.BotTurnRequest {
	home := "b0a1c2d3-0000-4000-8000-00000000000a"
	return domain.BotTurnRequest{Home: home, Message: "go", Model: "m", HomeFiles: &domain.BotHomeFiles{
		Bot:    domain.BotHomeIdentity{ID: home, Name: "Juno", WorkspaceID: "org-1"},
		Manual: "# Manual", TurnID: id, Seeds: map[string]string{"SOUL.md": "seed"},
	}}
}

// waitKept waits for the vault to keep a bundle other than before.
func waitKept(t *testing.T, vault *memVault, home string, before []byte) []byte {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		vault.mu.Lock()
		data := vault.kept[home]
		vault.mu.Unlock()
		if len(data) > 0 && string(data) != string(before) {
			return data
		}
		if time.Now().After(deadline) {
			t.Fatal("no new bundle was kept after the commit")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func (v *memVault) setCorrupt(corrupt bool) {
	v.mu.Lock()
	defer v.mu.Unlock()
	v.corrupt = corrupt
}
