package state_test

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/state"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

func byID(t *testing.T, s *state.Store) map[string]domain.Session {
	t.Helper()
	sessions, err := s.Load()
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]domain.Session{}
	for _, session := range sessions {
		out[session.ID] = session
	}
	return out
}

// Two runner processes over one state directory (`runner sessions create`
// run twice at once, with no daemon to go through) each write the sessions
// they made, and neither loses the other's. Regresses if a save writes the
// process's whole map over the file: the last one to save wins and the
// other's session is no longer on this host.
func TestTwoProcessesEachKeepTheSessionsTheyMade(t *testing.T) {
	dir := t.TempDir()
	first, second := state.New(dir), state.New(dir)
	_, _ = first.Load()
	_, _ = second.Load()

	if err := first.Save([]domain.Session{{ID: "a", State: domain.StateWorking}}); err != nil {
		t.Fatal(err)
	}
	if err := second.Save([]domain.Session{{ID: "b", State: domain.StateWorking}}); err != nil {
		t.Fatal(err)
	}

	if got := byID(t, state.New(dir)); len(got) != 2 {
		t.Fatalf("sessions on disk = %v, want a and b", got)
	}
}

// A session one process closed stays closed when another process, which
// still holds the copy it loaded before, saves its own change. Regresses if
// that stale copy is written back and the closed session reappears.
func TestASessionClosedByOneProcessIsNotReopenedByAnother(t *testing.T) {
	dir := t.TempDir()
	seed := state.New(dir)
	if err := seed.Save([]domain.Session{{ID: "a", State: domain.StateWorking}, {ID: "b", State: domain.StateWorking}}); err != nil {
		t.Fatal(err)
	}
	first, second := state.New(dir), state.New(dir)
	loaded, _ := first.Load()
	stale, _ := second.Load()

	for i := range loaded {
		if loaded[i].ID == "a" {
			loaded[i].State = domain.StateClosed
		}
	}
	if err := first.Save(loaded); err != nil {
		t.Fatal(err)
	}
	for i := range stale {
		if stale[i].ID == "b" {
			stale[i].State = domain.StateClosed
		}
	}
	if err := second.Save(stale); err != nil {
		t.Fatal(err)
	}

	got := byID(t, state.New(dir))
	if got["a"].State != domain.StateClosed || got["b"].State != domain.StateClosed {
		t.Fatalf("a = %s, b = %s; want both closed", got["a"].State, got["b"].State)
	}
}

// Many processes saving at once, each its own session, leave every one on
// disk. Regresses without a lock across the read and the write.
func TestConcurrentSavesFromManyProcessesLoseNothing(t *testing.T) {
	dir := t.TempDir()
	const n = 20
	var wg sync.WaitGroup
	for i := range n {
		wg.Go(func() {
			s := state.New(dir)
			_, _ = s.Load()
			if err := s.Save([]domain.Session{{ID: fmt.Sprintf("s-%d", i), State: domain.StateWorking}}); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()

	if got := byID(t, state.New(dir)); len(got) != n {
		t.Fatalf("%d of %d sessions on disk", len(got), n)
	}
}

// One process's own sessions are written as it holds them, its later
// changes included, and the file it reads back is what it wrote.
func TestAProcessSeesItsOwnChanges(t *testing.T) {
	dir := t.TempDir()
	s := state.New(dir)
	if err := s.Save([]domain.Session{{ID: "a", State: domain.StateCreating}}); err != nil {
		t.Fatal(err)
	}
	if err := s.Save([]domain.Session{{ID: "a", State: domain.StateWorking}}); err != nil {
		t.Fatal(err)
	}
	if got := byID(t, s); got["a"].State != domain.StateWorking {
		t.Fatalf("a = %s, want working", got["a"].State)
	}
}

// A session the host's CLI closed stays closed when the daemon, which still
// holds it live and sees its terminal gone, saves it as stopped. Regresses
// if a save writes its own change over one another process made to the same
// session since this one loaded it.
func TestADaemonsStaleChangeDoesNotReopenASessionTheCLIClosed(t *testing.T) {
	dir := t.TempDir()
	if err := state.New(dir).Save([]domain.Session{{ID: "x", State: domain.StateWorking}}); err != nil {
		t.Fatal(err)
	}
	cli, daemon := state.New(dir), state.New(dir)
	closing, _ := cli.Load()
	live, _ := daemon.Load()

	closing[0].State = domain.StateClosed
	if err := cli.Save(closing); err != nil {
		t.Fatal(err)
	}
	live[0].State = domain.StateStopped
	if err := daemon.Save(live); err != nil {
		t.Fatal(err)
	}

	if got := byID(t, state.New(dir)); got["x"].State != domain.StateClosed {
		t.Fatalf("x = %s, want closed", got["x"].State)
	}
}

// A session this process closed and then started again under the same id
// is written as it holds it: only another process's close is kept.
func TestAProcessMayReopenASessionItClosedItself(t *testing.T) {
	dir := t.TempDir()
	s := state.New(dir)
	if err := s.Save([]domain.Session{{ID: "x", State: domain.StateClosed}}); err != nil {
		t.Fatal(err)
	}
	if err := s.Save([]domain.Session{{ID: "x", State: domain.StateWorking}}); err != nil {
		t.Fatal(err)
	}
	if got := byID(t, s); got["x"].State != domain.StateWorking {
		t.Fatalf("x = %s, want working", got["x"].State)
	}
}

// damage is what a crash or a power cut can leave where the map was.
var damage = map[string][]byte{
	"empty": {},
	"half":  []byte(`[{"id":"a","state":"work`),
	"nul":   make([]byte, 512),
}

func setAside(t *testing.T, dir string) []string {
	t.Helper()
	kept, err := filepath.Glob(filepath.Join(dir, state.FileName+".damaged-*"))
	if err != nil {
		t.Fatal(err)
	}
	return kept
}

// A runner that starts on a damaged map starts, and the damaged file is
// still on disk, byte for byte, after the next session is saved. Regresses
// if the file is read as "no sessions": the first save then writes over the
// only record of what was there.
func TestADamagedMapIsSetAsideNotOverwritten(t *testing.T) {
	for name, content := range damage {
		t.Run(name, func(t *testing.T) {
			dir := t.TempDir()
			path := filepath.Join(dir, state.FileName)
			if err := os.WriteFile(path, content, 0o600); err != nil {
				t.Fatal(err)
			}
			s := state.New(dir)
			if got := byID(t, s); len(got) != 0 {
				t.Fatalf("a damaged map loaded as %v", got)
			}
			if err := s.Save([]domain.Session{{ID: "new", State: domain.StateWorking}}); err != nil {
				t.Fatal(err)
			}

			kept := setAside(t, dir)
			if len(kept) != 1 {
				t.Fatalf("set aside = %v, want the one damaged file", kept)
			}
			if raw, _ := os.ReadFile(kept[0]); !bytes.Equal(raw, content) {
				t.Fatalf("set aside %q, want %q", raw, content)
			}
			if got := byID(t, state.New(dir)); len(got) != 1 || got["new"].ID == "" {
				t.Fatalf("sessions on disk = %v, want the new one", got)
			}
		})
	}
}

// A map damaged while a runner holds it costs nothing: the next save sets
// the file aside and writes back every session the runner has, the ones it
// did not change included.
func TestAMapDamagedUnderARunningRunnerIsWrittenBackWhole(t *testing.T) {
	dir := t.TempDir()
	if err := state.New(dir).Save([]domain.Session{{ID: "a", State: domain.StateIdle}, {ID: "b", State: domain.StateIdle}}); err != nil {
		t.Fatal(err)
	}
	s := state.New(dir)
	held, err := s.Load()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, state.FileName), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := s.Save(append(held, domain.Session{ID: "c", State: domain.StateWorking})); err != nil {
		t.Fatal(err)
	}
	if got := byID(t, state.New(dir)); len(got) != 3 {
		t.Fatalf("sessions on disk = %v, want a, b and c", got)
	}
	if kept := setAside(t, dir); len(kept) != 1 {
		t.Fatalf("set aside = %v, want the one damaged file", kept)
	}
}

// When a damaged map cannot be moved out of the way, a save fails and the
// file stays as it is. Regresses if the save goes on and writes over it.
func TestADamagedMapThatCannotBeSetAsideIsNotWrittenOver(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root renames in a read-only directory")
	}
	dir := t.TempDir()
	s := state.New(dir)
	if err := s.Save(nil); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, state.FileName)
	if err := os.WriteFile(path, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(dir, 0o500); err != nil { //nolint:gosec // read-only on purpose
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(dir, 0o700) }) //nolint:gosec // a directory: 0700 is the private mode
	if _, err := s.Load(); err != nil {
		t.Fatalf("a damaged map stopped the runner: %v", err)
	}
	if err := s.Save([]domain.Session{{ID: "new"}}); err == nil {
		t.Fatal("the save went through")
	}
	if raw, _ := os.ReadFile(path); string(raw) != "{" {
		t.Fatalf("the damaged map now holds %q", raw)
	}
}

// Many runner processes starting on one damaged map set aside one file, and
// none of them moves away the good map another has already written.
func TestProcessesStartingOnADamagedMapSetItAsideOnce(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, state.FileName), []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	const n = 10
	var wg sync.WaitGroup
	for i := range n {
		wg.Go(func() {
			s := state.New(dir)
			_, _ = s.Load()
			if err := s.Save([]domain.Session{{ID: fmt.Sprintf("s-%d", i), State: domain.StateWorking}}); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if got := byID(t, state.New(dir)); len(got) != n {
		t.Fatalf("%d of %d sessions on disk", len(got), n)
	}
	if kept := setAside(t, dir); len(kept) != 1 {
		t.Fatalf("set aside = %v, want the one damaged file", kept)
	}
}

// A create one process gave up leaves the map, and a second process that
// loaded it meanwhile does not write it back: it holds the first task of a
// session that never was. Every other session either holds stays.
func TestACreateGivenUpLeavesTheMapForEveryProcess(t *testing.T) {
	dir := t.TempDir()
	daemon, cli := state.New(dir), state.New(dir)
	working := domain.Session{ID: "s-1", State: domain.StateWorking}
	creating := domain.Session{ID: "s-2", State: domain.StateCreating, Unfinished: &domain.Unfinished{}}
	if err := daemon.Save([]domain.Session{working, creating}); err != nil {
		t.Fatal(err)
	}
	loaded, err := cli.Load()
	if err != nil {
		t.Fatal(err)
	}

	if err := daemon.Save([]domain.Session{working}); err != nil {
		t.Fatal(err)
	}
	if err := cli.Save(append(loaded, domain.Session{ID: "s-3", State: domain.StateWorking})); err != nil {
		t.Fatal(err)
	}

	got := byID(t, state.New(dir))
	if _, kept := got["s-2"]; kept || len(got) != 2 {
		t.Fatalf("the map holds %v, want s-1 and s-3", got)
	}
}
