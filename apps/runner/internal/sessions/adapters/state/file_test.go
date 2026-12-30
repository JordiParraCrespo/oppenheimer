package state_test

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/state"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

const boot = "this-boot"

func open(dir string) *state.Store {
	return state.New(state.Options{Dir: dir, BootID: boot})
}

func load(t *testing.T, s *state.Store) map[string]app.StoredSession {
	t.Helper()
	sessions, err := s.Load()
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]app.StoredSession{}
	for _, session := range sessions {
		out[session.ID] = session
	}
	return out
}

func save(t *testing.T, s *state.Store, sessions ...domain.Session) {
	t.Helper()
	if err := s.Save(sessions); err != nil {
		t.Fatal(err)
	}
}

// states is each session on disk and its state, as the next runner reads them.
func states(t *testing.T, dir string) string {
	t.Helper()
	var out []string
	for id, session := range load(t, open(dir)) {
		out = append(out, id+"="+string(session.State))
	}
	slices.Sort(out)
	return strings.Join(out, " ")
}

func file(dir, id string) string { return filepath.Join(dir, "sessions", id+".json") }
func list(dir string) string     { return filepath.Join(dir, state.ListName) }

func write(t *testing.T, path string, content []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, content, 0o600); err != nil {
		t.Fatal(err)
	}
}

func setAside(t *testing.T, path string) []string {
	t.Helper()
	kept, err := filepath.Glob(path + ".damaged-*")
	if err != nil {
		t.Fatal(err)
	}
	return kept
}

// earlierVersion is a change made by a runner that keeps the list alone: it
// reads the list into a session's own fields and writes all of it back.
func earlierVersion(t *testing.T, dir string, change func([]domain.Session) []domain.Session) {
	t.Helper()
	var sessions []domain.Session
	if raw, err := os.ReadFile(list(dir)); err == nil {
		if err := json.Unmarshal(raw, &sessions); err != nil {
			t.Fatal(err)
		}
	}
	raw, err := json.Marshal(change(sessions))
	if err != nil {
		t.Fatal(err)
	}
	write(t, list(dir), raw)
}

var (
	working = domain.Session{ID: "a", State: domain.StateWorking}
	idle    = domain.Session{ID: "b", State: domain.StateIdle}
	closed  = domain.Session{ID: "a", State: domain.StateClosed}
)

// damage is what a crash or a power cut can leave where a file was.
var damage = map[string][]byte{
	"empty":   {},
	"half":    []byte(`{"version":1,"session":{"id":"a","state":"work`),
	"nul":     make([]byte, 512),
	"nothing": []byte(`{}`),
}

// A change to one session writes that session's file and no other's.
// Regresses if a save goes back to writing every session: a busy host then
// writes all it ever held at each turn of one agent.
func TestAChangeWritesOneSession(t *testing.T) {
	dir := t.TempDir()
	s := open(dir)
	save(t, s, working, idle)
	before, err := os.Stat(file(dir, "b"))
	if err != nil {
		t.Fatal(err)
	}

	save(t, s, closed, idle)

	after, err := os.Stat(file(dir, "b"))
	if err != nil {
		t.Fatal(err)
	}
	if !os.SameFile(before, after) {
		t.Fatal("b was written again with a's change")
	}
	if got := states(t, dir); got != "a=closed b=idle" {
		t.Fatalf("on disk: %s", got)
	}
}

// One damaged file costs that session's file alone: it is kept, byte for
// byte, every other session loads, and the session itself comes back from the
// list. Regresses if the file is read as "no such session" or written over.
func TestADamagedFileIsSetAsideAndItsSessionRestored(t *testing.T) {
	for name, content := range damage {
		t.Run(name, func(t *testing.T) {
			dir := t.TempDir()
			save(t, open(dir), working, idle)
			write(t, file(dir, "a"), content)

			if got := states(t, dir); got != "a=working b=idle" {
				t.Fatalf("loaded: %s", got)
			}
			kept := setAside(t, file(dir, "a"))
			if len(kept) != 1 {
				t.Fatalf("set aside = %v, want the one damaged file", kept)
			}
			if raw, _ := os.ReadFile(kept[0]); !bytes.Equal(raw, content) {
				t.Fatalf("set aside %q, want %q", raw, content)
			}
			// Restored on disk too, not only in what this load answered.
			if err := os.Remove(list(dir)); err != nil {
				t.Fatal(err)
			}
			if got := states(t, dir); got != "a=working b=idle" {
				t.Fatalf("left on disk: %s", got)
			}
		})
	}
}

// With no list to restore it from, a damaged file still costs one session.
func TestADamagedFileCostsNoOtherSession(t *testing.T) {
	dir := t.TempDir()
	save(t, open(dir), working, idle)
	write(t, file(dir, "a"), []byte("{"))
	write(t, list(dir), []byte("{"))

	if got := states(t, dir); got != "b=idle" {
		t.Fatalf("loaded: %s", got)
	}
	if len(setAside(t, file(dir, "a"))) != 1 || len(setAside(t, list(dir))) != 1 {
		t.Fatal("a damaged file was not kept")
	}
}

// A damaged list costs nothing: it is set aside and written again, by the
// next runner or by the next save of the one running.
func TestADamagedListIsWrittenAgainFromTheFiles(t *testing.T) {
	for _, running := range []bool{false, true} {
		dir := t.TempDir()
		s := open(dir)
		save(t, s, working, idle)
		write(t, list(dir), nil)
		if running {
			save(t, s, closed, idle)
		}
		if got := states(t, dir); !strings.HasSuffix(got, "b=idle") || !strings.HasPrefix(got, "a=") {
			t.Fatalf("running %v, loaded: %s", running, got)
		}
		if kept := setAside(t, list(dir)); len(kept) != 1 {
			t.Fatalf("running %v, set aside = %v", running, kept)
		}
		earlierVersion(t, dir, func(sessions []domain.Session) []domain.Session {
			if len(sessions) != 2 {
				t.Errorf("running %v, the list has %d sessions, want 2", running, len(sessions))
			}
			return sessions
		})
	}
}

// A damaged file that cannot be moved out of the way stays as it is, and the
// runner starts all the same.
func TestADamagedFileThatCannotBeSetAsideIsNotWrittenOver(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root renames in a read-only directory")
	}
	dir := t.TempDir()
	save(t, open(dir), working)
	write(t, file(dir, "a"), []byte("{"))
	folder := filepath.Dir(file(dir, "a"))
	if err := os.Chmod(folder, 0o500); err != nil { //nolint:gosec // read-only on purpose
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(folder, 0o700) }) //nolint:gosec // a directory: 0700 is the private mode
	if got := states(t, dir); got != "a=working" {
		t.Fatalf("loaded: %s", got)
	}
	if raw, _ := os.ReadFile(file(dir, "a")); string(raw) != "{" {
		t.Fatalf("the damaged file now holds %q", raw)
	}
}

// The first start after an update takes in the list the earlier version left,
// a session still being created included.
func TestTheListOfAnEarlierVersionIsTakenIn(t *testing.T) {
	dir := t.TempDir()
	unfinished := domain.Session{ID: "c", State: domain.StateCreating, Unfinished: &domain.Unfinished{Files: []string{"/x"}}}
	earlierVersion(t, dir, func([]domain.Session) []domain.Session {
		return []domain.Session{working, idle, unfinished}
	})

	if got := load(t, open(dir)); len(got) != 3 || got["c"].Unfinished == nil {
		t.Fatalf("loaded: %v", got)
	}
	if err := os.Remove(list(dir)); err != nil {
		t.Fatal(err)
	}
	if got := states(t, dir); got != "a=working b=idle c=creating" {
		t.Fatalf("left in the files: %s", got)
	}
}

// A runner rolled back to an earlier version finds every session, and what it
// did to them holds when a later runner starts again: a session it closed,
// one it made, and a create it gave up. Regresses if the files, older than
// the list by then, are taken over it: the closed session is live again and
// the new one is gone.
func TestWhatARolledBackRunnerDidIsTakenIn(t *testing.T) {
	dir := t.TempDir()
	creating := domain.Session{ID: "c", State: domain.StateCreating, Unfinished: &domain.Unfinished{}}
	save(t, open(dir), working, idle, creating)

	earlierVersion(t, dir, func(sessions []domain.Session) []domain.Session {
		if len(sessions) != 3 {
			t.Fatalf("the rolled back runner finds %d sessions, want 3", len(sessions))
		}
		return []domain.Session{closed, idle, {ID: "d", State: domain.StateWorking}}
	})

	for range 2 {
		if got := states(t, dir); got != "a=closed b=idle d=working" {
			t.Fatalf("after the update: %s", got)
		}
	}
}

// A runner that died between writing a session's file and the list loses
// neither: the file is what counts, and the next start brings the list along,
// so a rollback right after it does not bring the older copy back.
func TestASaveCutShortBeforeTheList(t *testing.T) {
	dir := t.TempDir()
	save(t, open(dir), working, idle)
	before, err := os.ReadFile(list(dir))
	if err != nil {
		t.Fatal(err)
	}
	save(t, open(dir), closed, idle, domain.Session{ID: "d", State: domain.StateStarting})
	write(t, list(dir), before)

	if got := states(t, dir); got != "a=closed b=idle d=starting" {
		t.Fatalf("loaded: %s", got)
	}
	raw, _ := os.ReadFile(list(dir))
	var listed []domain.Session
	if err := json.Unmarshal(raw, &listed); err != nil || len(listed) != 3 || listed[0].State != domain.StateClosed {
		t.Fatalf("the list holds %v (%v)", listed, err)
	}
}

// A create that was given up leaves the disk, since it holds the first task
// of a session that never was. A session missing from a save otherwise stays:
// the service leaves out the ones it does not understand.
func TestOnlyACreateGivenUpIsRemoved(t *testing.T) {
	dir := t.TempDir()
	s := open(dir)
	creating := domain.Session{ID: "c", State: domain.StateCreating, Unfinished: &domain.Unfinished{}}
	save(t, s, working, idle, creating)
	save(t, s, idle)
	if got := states(t, dir); got != "a=working b=idle" {
		t.Fatalf("on disk: %s", got)
	}
	earlierVersion(t, dir, func(sessions []domain.Session) []domain.Session {
		if len(sessions) != 2 {
			t.Errorf("the list has %d sessions, want 2", len(sessions))
		}
		return sessions
	})
}

// A save that failed is made good by the next one, whatever that one is for.
// Regresses if a session counts as saved before it is: a disk that was full
// for a moment then leaves it as it was until it next changes.
func TestAFailedSaveIsMadeGoodByTheNext(t *testing.T) {
	dir := t.TempDir()
	s := open(dir)
	save(t, s, idle)
	// A folder where the file goes: the write of a's file cannot land.
	if err := os.MkdirAll(filepath.Join(file(dir, "a"), "x"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := s.Save([]domain.Session{working, idle}); err == nil {
		t.Fatal("the save went through")
	}
	if err := os.RemoveAll(file(dir, "a")); err != nil {
		t.Fatal(err)
	}
	save(t, s, working, domain.Session{ID: "b", State: domain.StateDone})
	if got := states(t, dir); got != "a=working b=done" {
		t.Fatalf("on disk: %s", got)
	}
}

// A create given up after a save that got as far as its file leaves nothing.
// Regresses if only a save that went through counts: the failed create is then
// on disk for good, and the next runner offers to finish it.
func TestACreateIsRemovedAfterAHalfDoneSave(t *testing.T) {
	dir := t.TempDir()
	s := open(dir)
	save(t, s, idle)
	// A folder where another session's file goes: the create's own is written
	// first, and the save fails after it.
	if err := os.MkdirAll(filepath.Join(file(dir, "a"), "x"), 0o700); err != nil {
		t.Fatal(err)
	}
	creating := domain.Session{ID: "c", State: domain.StateCreating, Unfinished: &domain.Unfinished{}}
	if err := s.Save([]domain.Session{creating, idle, working}); err == nil {
		t.Fatal("the save went through")
	}
	if _, err := os.Stat(file(dir, "c")); err != nil {
		t.Fatalf("the create's file did not land, so this shows nothing: %v", err)
	}
	if err := os.RemoveAll(file(dir, "a")); err != nil {
		t.Fatal(err)
	}

	save(t, s, idle)
	if got := states(t, dir); got != "b=idle" {
		t.Fatalf("on disk: %s", got)
	}
}

// A file a newer runner wrote is neither read, moved nor written over by a
// change to another session.
func TestAFileOfANewerRunnerIsLeftAlone(t *testing.T) {
	dir := t.TempDir()
	newer := []byte(`{"version":2,"session":{"identity":"a"}}`)
	write(t, file(dir, "a"), newer)
	s := open(dir)
	if got := load(t, s); len(got) != 0 {
		t.Fatalf("loaded: %v", got)
	}
	save(t, s, idle)
	if raw, _ := os.ReadFile(file(dir, "a")); !bytes.Equal(raw, newer) {
		t.Fatalf("the file now holds %q", raw)
	}
}

// An earlier version's list is taken in once, also beside a file that has to
// be left alone. Regresses if that session keeps the list looking older: each
// save then writes every session again, as one of this boot.
func TestAnEarlierListIsTakenInOnceBesideAFileLeftAlone(t *testing.T) {
	dir := t.TempDir()
	write(t, file(dir, "a"), []byte(`{"version":2,"session":{"identity":"a"}}`))
	earlierVersion(t, dir, func([]domain.Session) []domain.Session { return []domain.Session{working, idle} })
	load(t, open(dir))

	second := state.New(state.Options{Dir: dir, BootID: "after-a-reboot"})
	load(t, second)
	save(t, second, idle, domain.Session{ID: "c", State: domain.StateStarting})
	if got := load(t, second); !got["b"].Rebooted {
		t.Fatal("b, saved before the reboot, reads as saved since")
	}
	earlierVersion(t, dir, func(sessions []domain.Session) []domain.Session {
		if len(sessions) != 3 {
			t.Errorf("the list has %d sessions, want 3: the one left alone too", len(sessions))
		}
		return sessions
	})
}

// A session is lost to a reboot by the boot it was saved in, each on its own.
// Regresses if one save after the reboot makes the others look like sessions
// of this boot (a kept one is then never brought back), or if the clock
// decides: one set forward at boot, or by hand, tells a reboot that was not.
func TestASessionKnowsTheBootItWasSavedIn(t *testing.T) {
	dir := t.TempDir()
	first := state.New(state.Options{Dir: dir, BootID: "one"})
	save(t, first, working, idle)

	second := state.New(state.Options{Dir: dir, BootID: "two"})
	if got := load(t, second); !got["a"].Rebooted || !got["b"].Rebooted {
		t.Fatalf("after a reboot: %v", got)
	}
	save(t, second, domain.Session{ID: "a", State: domain.StateStarting}, idle)
	got := load(t, state.New(state.Options{Dir: dir, BootID: "two"}))
	if got["a"].Rebooted || !got["b"].Rebooted {
		t.Fatalf("a was saved since the reboot and b was not: %v", got)
	}
	if got := load(t, state.New(state.Options{Dir: dir})); got["b"].Rebooted {
		t.Fatal("a machine that names no boot was taken for rebooted")
	}
}

// The list names no boot, so one an earlier version wrote before the machine
// started holds sessions lost to that reboot, and one written since does not.
func TestTheBootOfAnEarlierVersionsList(t *testing.T) {
	for name, tc := range map[string]struct {
		booted time.Duration
		want   bool
	}{"rebooted since": {time.Hour, true}, "same boot": {-time.Hour, false}} {
		t.Run(name, func(t *testing.T) {
			dir := t.TempDir()
			earlierVersion(t, dir, func([]domain.Session) []domain.Session { return []domain.Session{working} })
			options := state.Options{Dir: dir, BootID: boot, BootTime: func() (time.Time, bool) {
				return time.Now().Add(tc.booted), true
			}}
			// Twice: the second time from the file the first one made.
			for range 2 {
				if got := load(t, state.New(options)); got["a"].Rebooted != tc.want {
					t.Fatalf("rebooted = %v, want %v", got["a"].Rebooted, tc.want)
				}
			}
		})
	}
}

// Many runner processes starting at once on what needs putting right do it
// once, and each reads every session.
func TestProcessesStartingTogetherPutThingsRightOnce(t *testing.T) {
	dir := t.TempDir()
	save(t, open(dir), working, idle)
	write(t, file(dir, "a"), []byte("{"))
	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() {
			if sessions, err := open(dir).Load(); err != nil || len(sessions) != 2 {
				t.Errorf("loaded %d sessions, %v", len(sessions), err)
			}
		})
	}
	wg.Wait()
	if kept := setAside(t, file(dir, "a")); len(kept) != 1 {
		t.Fatalf("set aside = %v, want the one damaged file", kept)
	}
}
