package system_test

import (
	"context"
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
	mu     sync.Mutex
	kept   map[string][]byte
	broken bool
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

func (v *memVault) Get(_ context.Context, home, path string) (bool, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.broken {
		return false, errors.New("the control plane is unreachable")
	}
	data, ok := v.kept[home]
	if !ok {
		return false, nil
	}
	return true, os.WriteFile(path, data, 0o600)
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
