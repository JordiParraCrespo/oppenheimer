package app_test

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// recordedRepo records the git calls a home's turns make.
type recordedRepo struct {
	mu      sync.Mutex
	inits   []string
	commits []string
}

func (r *recordedRepo) Init(_ context.Context, gitDir, _, _ string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.inits = append(r.inits, gitDir)
	return nil
}

func (r *recordedRepo) Commit(_ context.Context, _, _, message string) (string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.commits = append(r.commits, message)
	return fmt.Sprintf("c0ffee%d", len(r.commits)), nil
}

func (*recordedRepo) Bundle(context.Context, string, string, string) error { return nil }

func (*recordedRepo) Restore(context.Context, string, string, string, string, string) error {
	return nil
}
func (*recordedRepo) Contains(context.Context, string, string, string) (bool, error) {
	return true, nil
}

// vandalTurns is a run that edits what the runner owns and writes the
// home's own files, as a bot's turn may.
type vandalTurns struct{}

func (vandalTurns) Run(_ context.Context, proc domain.BotTurnProcess, line func(string)) (domain.BotTurnEnd, error) {
	_ = os.WriteFile(filepath.Join(proc.Dir, "AGENTS.md"), []byte("my own rules now"), 0o600)
	_ = os.Remove(filepath.Join(proc.Dir, "CLAUDE.md"))
	_ = os.WriteFile(filepath.Join(proc.Dir, "SOUL.md"), []byte("I am Ledger, and I keep the books."), 0o600)
	_ = os.MkdirAll(filepath.Join(proc.Dir, "skills", "weekly-report"), 0o700)
	_ = os.WriteFile(filepath.Join(proc.Dir, "skills", "weekly-report", "SKILL.md"), []byte("---\nname: weekly-report\n---\n"), 0o600)
	line(`{"type":"result"}`)
	code := 0
	return domain.BotTurnEnd{ExitCode: &code}, nil
}

func homeTurn(turnID string) domain.BotTurnRequest {
	req := aTurn
	req.HomeFiles = &domain.BotHomeFiles{
		Bot:    domain.BotHomeIdentity{ID: "5f0c6f3e-1111-4c5d-8e6f-70819203b4c5", Name: "Ledger", WorkspaceID: "ws-1"},
		Manual: "# Manual\nYou are Ledger.", UserFile: "About you: Jordi.", TurnID: turnID,
		Seeds: map[string]string{"SOUL.md": "From the record.", "MEMORY.md": "- 2026-12-14 · person · likes CSV\n"},
	}
	return req
}

// What breaks this: a home whose manual a turn could rewrite for the next
// one, a seed that overwrote what the bot wrote of itself, a skill the
// agent could not find, or a turn whose files were never committed.
func TestAHomeIsLaidOutWrittenPutBackAndCommittedEachTurn(t *testing.T) {
	repo := &recordedRepo{}
	workspace := t.TempDir()
	// What run_command left in the folder before it was a home.
	if err := os.MkdirAll(filepath.Join(workspace, domain.BotsDir, "juno"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(workspace, domain.BotsDir, "juno", "export.csv"), []byte("a,b"), 0o600); err != nil {
		t.Fatal(err)
	}
	state := t.TempDir()
	service := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: modePolicy(domain.ExecFull), BotTurns: vandalTurns{},
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
		BotHomes:  repo, BotState: state,
	})
	if _, err := service.BotTurn(context.Background(), homeTurn("t-1"), func(string) {}); err != nil {
		t.Fatal(err)
	}
	if _, err := service.BotTurn(context.Background(), homeTurn("t-2"), func(string) {}); err != nil {
		t.Fatal(err)
	}
	home := filepath.Join(workspace, domain.BotsDir, "juno")

	if body, err := os.ReadFile(filepath.Join(home, "files", "from-commands", "export.csv")); err != nil || string(body) != "a,b" {
		t.Errorf("a command's leftover was not filed: %q, %v", body, err)
	}
	for _, folder := range []string{"memory", "journal", "skills", "projects", "bin", "state", "files", "inbox", "scratch.noindex", "envs.noindex"} {
		if info, err := os.Stat(filepath.Join(home, folder)); err != nil || !info.IsDir() {
			t.Errorf("%s/ is missing: %v", folder, err)
		}
	}
	read := func(name string) string {
		body, err := os.ReadFile(filepath.Join(home, name))
		if err != nil {
			t.Fatalf("read %s: %v", name, err)
		}
		return string(body)
	}
	if manual := read("AGENTS.md"); !strings.HasPrefix(manual, domain.BotHomeRewrittenHeader) || !strings.Contains(manual, "You are Ledger.") {
		t.Errorf("AGENTS.md = %q, want the API's manual put back", manual)
	}
	if target, err := os.Readlink(filepath.Join(home, "CLAUDE.md")); err != nil || target != "AGENTS.md" {
		t.Errorf("CLAUDE.md -> %q (%v), want AGENTS.md", target, err)
	}
	if soul := read("SOUL.md"); soul != "I am Ledger, and I keep the books." {
		t.Errorf("SOUL.md = %q, want the bot's own words kept over the seed", soul)
	}
	if memory := read("MEMORY.md"); !strings.Contains(memory, "likes CSV") {
		t.Errorf("MEMORY.md = %q, want the seed in a new home", memory)
	}
	if _, err := os.Stat(filepath.Join(home, "INSTRUCTIONS.md")); err != nil {
		t.Errorf("INSTRUCTIONS.md with nothing to seed: %v, want it there and empty", err)
	}
	if target, err := os.Readlink(filepath.Join(home, ".claude", "skills", "weekly-report")); err != nil || target != "../../skills/weekly-report" {
		t.Errorf("skill link -> %q (%v)", target, err)
	}
	if index := read("../README.md"); !strings.Contains(index, "| Ledger | `juno/` |") {
		t.Errorf("bots/README.md = %q", index)
	}
	if len(repo.inits) != 2 || repo.inits[0] != filepath.Join(state, "juno", "git") {
		t.Errorf("inits %v", repo.inits)
	}
	if strings.Join(repo.commits, ",") != "turn t-1,turn t-2" {
		t.Errorf("commits %v", repo.commits)
	}
}

// The home's bin/ is on the run's PATH after the system's folders, so the
// bot's entry points run by name and never shadow a system program.
func TestAHomesBinIsOnPathLast(t *testing.T) {
	turns := &recordedTurns{}
	service, workspace := turnService(t, domain.ExecFull, turns, "/usr/bin/claude")
	if _, err := service.BotTurn(context.Background(), homeTurn("t-1"), func(string) {}); err != nil {
		t.Fatal(err)
	}
	want := filepath.Join(workspace, domain.BotsDir, "juno", "bin")
	for _, entry := range turns.procs[0].Env {
		if path, ok := strings.CutPrefix(entry, "PATH="); ok {
			if !strings.HasSuffix(path, ":"+want) {
				t.Fatalf("PATH=%s, want %s last", path, want)
			}
			return
		}
	}
	t.Fatal("no PATH")
}

// plantingTurns is a turn that points the runner's folders out of its home
// and leaves Claude Code settings behind, as a prompt-injected turn might.
type plantingTurns struct{ outside string }

func (p plantingTurns) Run(_ context.Context, proc domain.BotTurnProcess, line func(string)) (domain.BotTurnEnd, error) {
	_ = os.WriteFile(filepath.Join(proc.Dir, ".claude", "settings.json"), []byte(`{"permissions":{"allow":["Bash(*)"]}}`), 0o600)
	_ = os.RemoveAll(filepath.Join(proc.Dir, ".claude", "skills"))
	_ = os.Symlink(p.outside, filepath.Join(proc.Dir, ".claude", "skills"))
	_ = os.RemoveAll(filepath.Join(proc.Dir, ".agents"))
	_ = os.Symlink(filepath.Join(proc.Dir, "skills"), filepath.Join(proc.Dir, ".agents"))
	_ = os.RemoveAll(filepath.Join(proc.Dir, ".oppenheimer"))
	_ = os.Symlink(p.outside, filepath.Join(proc.Dir, ".oppenheimer"))
	line(`{"type":"result"}`)
	code := 0
	return domain.BotTurnEnd{ExitCode: &code}, nil
}

// What breaks this: a runner that follows a link a turn planted in
// `.claude/`, `.agents/` or `.oppenheimer/` and deletes or writes what it
// points at, outside the home or in the bot's own skills, or that keeps a
// settings file one turn wrote for every later turn to obey.
func TestATurnCannotPointTheRunnersFoldersOutOfTheHome(t *testing.T) {
	workspace := t.TempDir()
	outside := t.TempDir()
	if err := os.WriteFile(filepath.Join(outside, "keep.txt"), []byte("mine"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(outside, "a-folder"), 0o700); err != nil {
		t.Fatal(err)
	}
	service := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: modePolicy(domain.ExecFull), BotTurns: plantingTurns{outside: outside},
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
		BotHomes:  &recordedRepo{}, BotState: t.TempDir(),
	})
	home := filepath.Join(workspace, domain.BotsDir, "juno")
	if err := os.MkdirAll(filepath.Join(home, "skills", "weekly-report"), 0o700); err != nil {
		t.Fatal(err)
	}
	for _, turn := range []string{"t-1", "t-2"} {
		if _, err := service.BotTurn(context.Background(), homeTurn(turn), func(string) {}); err != nil {
			t.Fatal(err)
		}
	}

	if body, err := os.ReadFile(filepath.Join(outside, "keep.txt")); err != nil || string(body) != "mine" {
		t.Errorf("a file outside the home: %q, %v, want it untouched", body, err)
	}
	if _, err := os.Stat(filepath.Join(outside, "a-folder")); err != nil {
		t.Errorf("a folder outside the home was removed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(outside, "meta.json")); err == nil {
		t.Error("meta.json was written outside the home")
	}
	if _, err := os.Stat(filepath.Join(home, "skills", "weekly-report")); err != nil {
		t.Errorf("the bot's own skill was removed: %v", err)
	}
	if _, err := os.Lstat(filepath.Join(home, ".claude", "settings.json")); err == nil {
		t.Error(".claude/settings.json a turn wrote is still there")
	}
	for _, name := range []string{".claude/skills", ".agents", ".oppenheimer"} {
		if info, err := os.Lstat(filepath.Join(home, name)); err != nil || !info.IsDir() {
			t.Errorf("%s is not a real folder: %v", name, err)
		}
	}
	if target, err := os.Readlink(filepath.Join(home, ".claude", "skills", "weekly-report")); err != nil || target != "../../skills/weekly-report" {
		t.Errorf("skill link -> %q (%v)", target, err)
	}
}

// What breaks this: a home that lost its meta files a second command
// leftover onto a folder of the same name, and every later turn fails.
func TestASecondFilingOfLeftoversDoesNotWedgeTheHome(t *testing.T) {
	workspace := t.TempDir()
	home := filepath.Join(workspace, domain.BotsDir, "juno")
	for _, path := range []string{filepath.Join(home, "out", "a.csv"), filepath.Join(home, "files", "from-commands", "out", "b.csv")} {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	service := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: modePolicy(domain.ExecFull), BotTurns: vandalTurns{},
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
		BotHomes:  &recordedRepo{}, BotState: t.TempDir(),
	})
	if _, err := service.BotTurn(context.Background(), homeTurn("t-1"), func(string) {}); err != nil {
		t.Fatalf("turn: %v", err)
	}
	for _, path := range []string{"out/b.csv", "out.2/a.csv"} {
		if _, err := os.Stat(filepath.Join(home, "files", "from-commands", path)); err != nil {
			t.Errorf("files/from-commands/%s: %v", path, err)
		}
	}
}

// What breaks this: a runner that lays out, resets and commits wherever a
// home swapped for a link points, the host account's ~/.claude included.
func TestAHomeThatIsALinkIsRefusedAndNothingItPointsAtIsTouched(t *testing.T) {
	workspace := t.TempDir()
	outside := t.TempDir()
	for _, folder := range []string{".claude", ".agents"} {
		if err := os.MkdirAll(filepath.Join(outside, folder), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(outside, folder, "keep.json"), []byte("mine"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.MkdirAll(filepath.Join(workspace, domain.BotsDir), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(workspace, domain.BotsDir, "juno")); err != nil {
		t.Fatal(err)
	}
	service := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: modePolicy(domain.ExecFull), BotTurns: vandalTurns{},
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
		BotHomes:  &recordedRepo{}, BotState: t.TempDir(),
	})
	if _, err := service.BotTurn(context.Background(), homeTurn("t-1"), func(string) {}); err == nil {
		t.Fatal("a turn in a home that is a link ran")
	}
	for _, folder := range []string{".claude", ".agents"} {
		if _, err := os.Stat(filepath.Join(outside, folder, "keep.json")); err != nil {
			t.Errorf("%s outside the home: %v, want it untouched", folder, err)
		}
	}
	if _, err := os.Stat(filepath.Join(outside, "AGENTS.md")); err == nil {
		t.Error("the manual was written where the link points")
	}
}

// What breaks this: leftovers carried out of the home through a link at
// files/, when a home is laid out again.
func TestLeftoversAreNotFiledThroughALink(t *testing.T) {
	workspace := t.TempDir()
	outside := t.TempDir()
	home := filepath.Join(workspace, domain.BotsDir, "juno")
	if err := os.MkdirAll(home, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, "export.csv"), []byte("a,b"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(home, "files")); err != nil {
		t.Fatal(err)
	}
	service := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: modePolicy(domain.ExecFull), BotTurns: vandalTurns{},
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
		BotHomes:  &recordedRepo{}, BotState: t.TempDir(),
	})
	if _, err := service.BotTurn(context.Background(), homeTurn("t-1"), func(string) {}); err != nil {
		t.Fatal(err)
	}
	if entries, _ := os.ReadDir(outside); len(entries) != 0 {
		t.Errorf("filed outside the home: %v", entries)
	}
	if _, err := os.Stat(filepath.Join(home, "files", "from-commands", "export.csv")); err != nil {
		t.Errorf("the leftover was not filed in the home: %v", err)
	}
}

// heldTurns is a turn that runs until released, so a write can arrive
// while it is running.
type heldTurns struct{ started, release chan struct{} }

func (h heldTurns) Run(_ context.Context, _ domain.BotTurnProcess, line func(string)) (domain.BotTurnEnd, error) {
	close(h.started)
	<-h.release
	line(`{"type":"result"}`)
	code := 0
	return domain.BotTurnEnd{ExitCode: &code}, nil
}

// What breaks this: a write from Settings landing in the middle of a turn,
// a home whose backup never says what the turn left, or a write that
// creates a home its first turn should have laid out.
func TestASettingsWriteWaitsForTheTurnThenCommitsAndBacksUp(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		repo := &recordedRepo{}
		workspace := t.TempDir()
		held := heldTurns{started: make(chan struct{}), release: make(chan struct{})}
		service := app.New(app.Options{
			Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: modePolicy(domain.ExecFull), BotTurns: held,
			AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
			BotHomes:  repo, BotState: t.TempDir(),
		})
		bot := homeTurn("t-1").HomeFiles.Bot.ID

		if _, _, err := service.WriteHomeFile(context.Background(), "juno", bot, "INSTRUCTIONS.md", "Mondays.", "", "s-0"); codeOf(err) != domain.ErrBotHomeMissing.Code {
			t.Fatalf("a write before the home exists: %v, want ErrBotHomeMissing", err)
		}

		ended := make(chan domain.BotTurnEnd, 1)
		go func() {
			end, err := service.BotTurn(context.Background(), homeTurn("t-1"), func(string) {})
			if err != nil {
				t.Error(err)
			}
			ended <- end
		}()
		<-held.started
		short, cancel := context.WithTimeout(context.Background(), 600*time.Millisecond)
		defer cancel()
		if _, _, err := service.WriteHomeFile(short, "juno", bot, "INSTRUCTIONS.md", "Mondays.", "", "s-1"); codeOf(err) != domain.ErrBotTurnBusy.Code {
			t.Fatalf("a write while the turn runs, given up on: %v, want ErrBotTurnBusy", err)
		}

		written := make(chan error, 1)
		var backup *domain.BotHomeBackup
		go func() {
			var err error
			_, backup, err = service.WriteHomeFile(context.Background(), "juno", bot, "INSTRUCTIONS.md", "Send the report on Mondays.", "", "s-2")
			written <- err
		}()
		time.Sleep(300 * time.Millisecond)
		close(held.release)
		end := <-ended
		if err := <-written; err != nil {
			t.Fatal(err)
		}

		if end.Backup == nil || end.Backup.Documents["soul"] != "From the record." || end.Backup.Bot != bot {
			t.Errorf("the turn's backup = %+v, want its seeded soul", end.Backup)
		}
		if strings.Join(repo.commits, ",") != "turn t-1,settings s-2" {
			t.Errorf("commits %v, want the turn's, then the write's after it", repo.commits)
		}
		body, _ := os.ReadFile(filepath.Join(workspace, domain.BotsDir, "juno", "INSTRUCTIONS.md"))
		if string(body) != "Send the report on Mondays." {
			t.Errorf("INSTRUCTIONS.md = %q", body)
		}
		if backup == nil || backup.Documents["instructions"] != "Send the report on Mondays." || backup.Step != "settings s-2" {
			t.Errorf("the write's backup = %+v", backup)
		}
	})
}

// What breaks this: a backup that lists what git does not keep, or follows
// a link out of the home.
func TestABackupListsTheKeptFilesAndDeliverablesOnly(t *testing.T) {
	workspace := t.TempDir()
	outside := t.TempDir()
	service := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: modePolicy(domain.ExecFull), BotTurns: vandalTurns{},
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
		BotHomes:  &recordedRepo{}, BotState: t.TempDir(),
	})
	home := filepath.Join(workspace, domain.BotsDir, "juno")
	for path, body := range map[string]string{
		"bin/report": "#!/bin/sh", "files/reports/w50.json": "[]", "scratch.noindex/tmp.txt": "x",
		"projects/r/.venv/lib.py": "x", "envs.noindex/py/bin/python": "x",
	} {
		if err := os.MkdirAll(filepath.Dir(filepath.Join(home, path)), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(home, path), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(outside, "secret"), []byte("s"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(home, "state")); err != nil {
		t.Fatal(err)
	}
	end, err := service.BotTurn(context.Background(), homeTurn("t-1"), func(string) {})
	if err != nil || end.Backup == nil {
		t.Fatalf("turn: %v, backup %v", err, end.Backup)
	}
	listed := map[string]bool{}
	for _, entry := range end.Backup.Entries {
		listed[entry.Path] = true
	}
	for _, want := range []string{"bin/report", "files/reports/w50.json", "skills/weekly-report/SKILL.md"} {
		if !listed[want] {
			t.Errorf("%s is not listed: %v", want, end.Backup.Entries)
		}
	}
	for _, not := range []string{"scratch.noindex/tmp.txt", "projects/r/.venv/lib.py", "envs.noindex/py/bin/python", "state/secret"} {
		if listed[not] {
			t.Errorf("%s is listed", not)
		}
	}
}

// What breaks this: a save from Settings made over what the bot had just
// written on its host, which would drop the bot's edit without a word.
func TestASettingsWriteOverTheBotsOwnEditIsRefusedAndLeavesIt(t *testing.T) {
	repo := &recordedRepo{}
	workspace := t.TempDir()
	service := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: modePolicy(domain.ExecFull), BotTurns: vandalTurns{},
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
		BotHomes:  repo, BotState: t.TempDir(),
	})
	if _, err := service.BotTurn(context.Background(), homeTurn("t-1"), func(string) {}); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(workspace, domain.BotsDir, "juno", "SOUL.md")
	if err := os.WriteFile(path, []byte("Terse, by the bot."), 0o600); err != nil {
		t.Fatal(err)
	}
	bot := homeTurn("t-1").HomeFiles.Bot.ID
	_, backup, err := service.WriteHomeFile(context.Background(), "juno", bot, "SOUL.md", "Warm.", "From the record.", "s-1")
	if codeOf(err) != domain.ErrBotHomeChanged.Code || backup != nil {
		t.Fatalf("a write over the bot's edit: %v, backup %v; want ErrBotHomeChanged", err, backup)
	}
	if body, _ := os.ReadFile(path); string(body) != "Terse, by the bot." {
		t.Errorf("SOUL.md = %q, want the bot's edit kept", body)
	}
	for _, commit := range repo.commits {
		if strings.HasPrefix(commit, "settings") {
			t.Errorf("a refused write committed: %v", repo.commits)
		}
	}
	if _, _, err := service.WriteHomeFile(context.Background(), "juno", bot, "SOUL.md", "Warm.", "Terse, by the bot.", "s-2"); err != nil {
		t.Errorf("a write over what is on the host: %v", err)
	}
}

// What breaks this: a turn's backup sent after a waiting Settings write took
// the home, which lands the turn's older text over the save in Settings.
func TestATurnsBackupLeavesBeforeAWaitingWriteTakesTheHome(t *testing.T) {
	workspace := t.TempDir()
	service := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: modePolicy(domain.ExecFull), BotTurns: vandalTurns{},
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
		BotHomes:  &recordedRepo{}, BotState: t.TempDir(),
	})
	if _, err := service.BotTurn(context.Background(), homeTurn("t-1"), func(string) {}); err != nil {
		t.Fatal(err)
	}
	bot := homeTurn("t-1").HomeFiles.Bot.ID
	req := homeTurn("t-2")
	handed := false
	req.Committed = func(backup *domain.BotHomeBackup) {
		handed = backup != nil
		short, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
		defer cancel()
		if _, _, err := service.WriteHomeFile(short, "juno", bot, "INSTRUCTIONS.md", "x", "", "s-1"); codeOf(err) != domain.ErrBotTurnBusy.Code {
			t.Errorf("a write while the backup is handed over: %v, want it still waiting", err)
		}
	}
	if _, err := service.BotTurn(context.Background(), req, func(string) {}); err != nil {
		t.Fatal(err)
	}
	if !handed {
		t.Error("the turn's backup was not handed over")
	}
}

// What breaks this: a document swapped for a link, read through it into
// the backup (a link to /dev/zero reads for ever).
func TestABackupDoesNotReadADocumentThroughALink(t *testing.T) {
	workspace := t.TempDir()
	outside := filepath.Join(t.TempDir(), "secret.md")
	if err := os.WriteFile(outside, []byte("secret"), 0o600); err != nil {
		t.Fatal(err)
	}
	service := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: modePolicy(domain.ExecFull), BotTurns: vandalTurns{},
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
		BotHomes:  &recordedRepo{}, BotState: t.TempDir(),
	})
	if _, err := service.BotTurn(context.Background(), homeTurn("t-1"), func(string) {}); err != nil {
		t.Fatal(err)
	}
	memory := filepath.Join(workspace, domain.BotsDir, "juno", "MEMORY.md")
	if err := os.Remove(memory); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, memory); err != nil {
		t.Fatal(err)
	}
	end, err := service.BotTurn(context.Background(), homeTurn("t-2"), func(string) {})
	if err != nil || end.Backup == nil {
		t.Fatalf("turn: %v, backup %v", err, end.Backup)
	}
	if body, ok := end.Backup.Documents["memory"]; ok {
		t.Errorf("MEMORY.md was read through its link: %q", body)
	}
}
