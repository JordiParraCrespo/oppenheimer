package app_test

import (
	"context"
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// fakeHarness runs the service on the in-memory adapters (package fake).
type fakeHarness struct {
	svc       *app.Service
	terminals *fake.Terminals
	worktrees *fake.Worktrees
	events    *recorder
	store     *memoryStore
	files     *fake.Files
	places    *fake.Places
}

type memoryStore struct {
	sessions []domain.Session
	saves    int
	// refuses is what Save answers instead of keeping anything.
	refuses error
}

func (m *memoryStore) Load() ([]app.StoredSession, error) { return stored(m.sessions, false), nil }

func (m *memoryStore) Save(sessions []domain.Session) error {
	if m.refuses != nil {
		return m.refuses
	}
	m.sessions = sessions
	m.saves++
	return nil
}

func newFakeHarness(t *testing.T) *fakeHarness {
	t.Helper()
	worktrees := fake.NewWorktrees()
	h := newFakeHarnessWith(t, worktrees)
	h.worktrees = worktrees
	return h
}

// newFakeHarnessWith is newFakeHarness over a git of the test's own.
func newFakeHarnessWith(t *testing.T, worktrees app.Worktrees) *fakeHarness {
	t.Helper()
	terminals := fake.NewTerminals()
	events, store, files, places := &recorder{}, &memoryStore{}, fake.NewFiles(), fake.NewPlaces()
	svc, err := app.New(app.Options{
		Terminals: terminals, Worktrees: worktrees, Classifier: manifest.New(manifest.Options{}),
		Store: store, Publisher: events, Files: files,
		Places: places, Layout: domain.Layout{Root: "/home/jordi/oppenheimer"},
		Env: func(s domain.Session) map[string]string {
			return map[string]string{"OPPENHEIMER_SESSION": s.ID}
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	return &fakeHarness{svc: svc, terminals: terminals, events: events, store: store, files: files, places: places}
}

func (h *fakeHarness) open(t *testing.T) domain.Session {
	t.Helper()
	session, err := h.svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude,
	})
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	return session
}

func TestCreateFetchesTheStoreAddsAWorktreeAndStartsTheAgent(t *testing.T) {
	h := newFakeHarness(t)

	session := h.open(t)

	if h.worktrees.Mirrors["jordi/oppenheimer"] != 1 {
		t.Fatalf("mirrors = %v", h.worktrees.Mirrors)
	}
	if branch := h.worktrees.Paths[session.Worktree]; branch != session.Branch {
		t.Fatalf("worktree %q is on %q, want %q", session.Worktree, branch, session.Branch)
	}
	// The pane is made before the worktree is, so it starts in the directory
	// the worktree will be in, and the agent is launched in the worktree once
	// there is one: started in place, not typed into the shell.
	if dir := h.terminals.Dir(session.TmuxName()); dir != session.Dir || dir == session.Worktree {
		t.Fatalf("the tmux session started in %q, want the session's folder %q", dir, session.Dir)
	}
	launched := h.terminals.Launches[session.Target(0)]
	if launched.Dir != session.Worktree || launched.Command == "" {
		t.Fatalf("window 0 was not launched into the worktree: %+v", launched)
	}
	if keys := h.terminals.Screens[session.TmuxName()]; keys != "" {
		t.Fatalf("the launch was typed into the pane: %q", keys)
	}
	// Set once at creation, inherited by every window, which is how the
	// credential helper knows which session it is answering for.
	if env := h.terminals.Env(session.TmuxName()); env["OPPENHEIMER_SESSION"] != session.ID {
		t.Fatalf("env = %v", env)
	}
}

func TestCreateWithoutTmuxRefusesBeforeTouchingGit(t *testing.T) {
	h := newFakeHarness(t)
	h.terminals.Missing = true

	_, err := h.svc.Create(context.Background(), app.CreateInput{Repo: "jordi/oppenheimer"})

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "TMUX_001" {
		t.Fatalf("err = %v, want TMUX_001", err)
	}
	if len(h.worktrees.Mirrors) != 0 {
		t.Fatal("nothing should have been cloned on a host that cannot run a session")
	}
}

func TestRefreshMovesTheStateWithTheScreen(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)

	for screen, want := range map[string]domain.State{
		"⠹ Thinking… (12s · esc to interrupt)":     domain.StateWorking,
		"Do you want to proceed?\n 1. Yes\n 2. No": domain.StateBlocked,
		"claude v2\n\n>\n":                         domain.StateIdle,
	} {
		h.terminals.Screens[session.Target(0)] = screen
		refreshed, err := h.svc.Refresh(context.Background(), session.ID)
		if err != nil {
			t.Fatal(err)
		}
		if refreshed.State != want {
			t.Fatalf("screen %q → %q, want %q", screen, refreshed.State, want)
		}
	}
	if len(h.events.states) == 0 {
		t.Fatal("state changes are published so the control plane can derive the sidebar")
	}
}

func TestRefreshPutsTheLoginURLOnTheSession(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	h.terminals.Screens[session.Target(0)] = "Open https://claude.ai/oauth/authorize?code=true to log in"

	refreshed, err := h.svc.Refresh(context.Background(), session.ID)
	if err != nil {
		t.Fatal(err)
	}

	if refreshed.State != domain.StateBlocked || !strings.HasPrefix(refreshed.LoginURL, "https://claude.ai/") {
		t.Fatalf("session = %+v", refreshed)
	}
}

func TestListAndGetHandOutIndependentSessions(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	if _, err := h.svc.OpenWindow(context.Background(), session.ID, app.WindowInput{}); err != nil {
		t.Fatal(err)
	}

	listed := h.svc.List()[0]
	listed.Windows[0].Name = "mutated by a caller"
	held, err := h.svc.Get(session.ID)
	if err != nil {
		t.Fatal(err)
	}
	held.Windows = append(held.Windows, domain.Window{Index: 99})

	again, _ := h.svc.Get(session.ID)
	if again.Windows[0].Name == "mutated by a caller" || len(again.Windows) != 2 {
		t.Fatalf("stored session was changed from outside: %+v", again.Windows)
	}
}

func TestAdoptTakesBackLiveSessionsAndStopsTheRest(t *testing.T) {
	h := newFakeHarness(t)
	live := h.open(t)
	gone := h.open(t)
	if err := h.terminals.Kill(context.Background(), gone.TmuxName()); err != nil {
		t.Fatal(err)
	}

	adopted, err := h.svc.Adopt(context.Background())
	if err != nil {
		t.Fatal(err)
	}

	if len(adopted) != 1 || adopted[0].ID != live.ID {
		t.Fatalf("adopted = %+v", adopted)
	}
	stopped, _ := h.svc.Get(gone.ID)
	if stopped.State != domain.StateStopped {
		t.Fatalf("a session whose tmux is gone is stopped, not lost: %q", stopped.State)
	}
	if _, ok := h.worktrees.Paths[stopped.Worktree]; !ok {
		t.Fatal("the worktree must survive a stopped session")
	}
}

func TestCloseKeepsUnsavedWorkAndForceMeansIt(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	h.worktrees.DirtyPaths[session.Worktree] = true

	kept, err := h.svc.Close(context.Background(), session.ID, app.CloseInput{Push: true})

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "GIT_003" {
		t.Fatalf("err = %v, want GIT_003", err)
	}
	if !kept.Dirty || kept.State != domain.StateStopped {
		t.Fatalf("session = %+v", kept)
	}
	if _, ok := h.worktrees.Paths[session.Worktree]; !ok {
		t.Fatal("the worktree with unsaved work must still be there")
	}

	forced, err := h.svc.Close(context.Background(), session.ID, app.CloseInput{Force: true})
	if err != nil {
		t.Fatalf("forced close: %v", err)
	}
	if forced.State != domain.StateClosed {
		t.Fatalf("state = %q", forced.State)
	}
	if _, ok := h.worktrees.Paths[session.Worktree]; ok {
		t.Fatal("--force removes the worktree")
	}
}

func TestClosePushesForTheSession(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)

	closed, err := h.svc.Close(context.Background(), session.ID, app.CloseInput{Push: true})
	if err != nil {
		t.Fatal(err)
	}
	if closed.State != domain.StateClosed {
		t.Fatalf("state = %q, want closed", closed.State)
	}
	if _, ok := h.worktrees.Paths[session.Worktree]; ok {
		t.Fatal("a closed session's worktree is removed")
	}
	if len(h.worktrees.PushedFor) != 1 || h.worktrees.PushedFor[0] != session.ID {
		t.Fatalf("pushed for %q, want [%q]", h.worktrees.PushedFor, session.ID)
	}
}

func TestCloseIsIdempotentEnoughToRetry(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)

	if _, err := h.svc.Close(context.Background(), session.ID, app.CloseInput{Push: true}); err != nil {
		t.Fatal(err)
	}
	// A retried close — a redelivered command, or a person pressing twice —
	// must not fail.
	if _, err := h.svc.Close(context.Background(), session.ID, app.CloseInput{Push: true}); err != nil {
		t.Fatalf("second close: %v", err)
	}
}

// A worktree someone deleted on the host leaves nothing to push or keep, so
// the close goes through instead of refusing it as unpushed work for ever.
func TestCloseResolvesASessionWhoseWorktreeWasDeletedOnTheHost(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	delete(h.worktrees.Paths, session.Worktree)

	closed, err := h.svc.Close(context.Background(), session.ID, app.CloseInput{Push: true})
	if err != nil {
		t.Fatalf("close: %v", err)
	}
	if closed.State != domain.StateClosed {
		t.Fatalf("state = %q, want closed", closed.State)
	}
	if len(h.worktrees.Pushed) != 0 {
		t.Fatalf("pushed %q from a worktree that is gone", h.worktrees.Pushed)
	}
}

// A session this host holds no record of — removed by hand, or lost with a
// reinstall — is answered as closed, so its row can still be deleted.
func TestCloseAnswersClosedForASessionThisHostDoesNotHold(t *testing.T) {
	h := newFakeHarness(t)

	closed, err := h.svc.Close(context.Background(), "gone-session", app.CloseInput{Push: true})
	if err != nil {
		t.Fatalf("close: %v", err)
	}
	if closed.ID != "gone-session" || closed.State != domain.StateClosed {
		t.Fatalf("session = %+v, want gone-session closed", closed)
	}
	if !slices.Equal(h.events.states, []domain.State{domain.StateClosed}) {
		t.Fatalf("published %q, want [closed]", h.events.states)
	}
}

// Restarting a session whose worktree was deleted on the host cannot bring
// anything back: it is closed, and the restart refused, rather than an agent
// resumed in a directory that is not there.
func TestRestartClosesASessionWhoseWorktreeWasDeletedOnTheHost(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	if _, err := h.svc.Stop(context.Background(), session.ID); err != nil {
		t.Fatal(err)
	}
	delete(h.worktrees.Paths, session.Worktree)

	_, err := h.svc.Restart(context.Background(), session.ID)

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != domain.ErrNotRunning.Code {
		t.Fatalf("err = %v, want %s", err, domain.ErrNotRunning.Code)
	}
	if got, _ := h.svc.Get(session.ID); got.State != domain.StateClosed {
		t.Fatalf("state = %q, want closed", got.State)
	}
	if names, _ := h.terminals.List(context.Background()); len(names) != 0 {
		t.Fatalf("a terminal was started for a session that is gone: %v", names)
	}
	if last := h.events.states[len(h.events.states)-1]; last != domain.StateClosed {
		t.Fatalf("last published %q, want closed", last)
	}
}

// Restarting a session this host holds no record of closes it too.
func TestRestartAnswersClosedForASessionThisHostDoesNotHold(t *testing.T) {
	h := newFakeHarness(t)

	if _, err := h.svc.Restart(context.Background(), "gone-session"); err == nil {
		t.Fatal("a restart of a session that is gone must be refused")
	}
	if !slices.Equal(h.events.states, []domain.State{domain.StateClosed}) {
		t.Fatalf("published %q, want [closed]", h.events.states)
	}
}

// A session closed on the host already (`runner sessions close`) is closed
// again when the console asks, and says so: the console's row resolves on
// that answer and on nothing else.
func TestCloseAnswersAgainForASessionAlreadyClosed(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	if _, err := h.svc.Close(context.Background(), session.ID, app.CloseInput{Force: true}); err != nil {
		t.Fatal(err)
	}
	before := len(h.events.states)

	if _, err := h.svc.Close(context.Background(), session.ID, app.CloseInput{Push: true}); err != nil {
		t.Fatalf("second close: %v", err)
	}
	if got := h.events.states[before:]; !slices.Equal(got, []domain.State{domain.StateClosed}) {
		t.Fatalf("published %q, want [closed]", got)
	}
}

// Attach opens a live session's window. That detaching leaves the session
// running is tmux's to prove (adapters/tmux/tmux_test.go).
func TestAttachOpensALiveWindow(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)

	attachment, err := h.svc.Attach(context.Background(), session.ID, 0, app.Size{Cols: 80, Rows: 24}, false)
	if err != nil || attachment == nil || h.terminals.Attached != 1 {
		t.Fatalf("attach to window 0: attachment=%v attached=%d err=%v", attachment, h.terminals.Attached, err)
	}
	if err := attachment.Close(); err != nil {
		t.Fatal(err)
	}
}

func TestAttachRefusesAWindowThatDoesNotExist(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)

	_, err := h.svc.Attach(context.Background(), session.ID, 7, app.Size{}, false)

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "SESS_001" {
		t.Fatalf("err = %v, want SESS_001 for a window that does not exist", err)
	}
}

func TestAttachRefusesAStoppedSession(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	if err := h.terminals.Kill(context.Background(), session.TmuxName()); err != nil {
		t.Fatal(err)
	}
	if _, err := h.svc.Refresh(context.Background(), session.ID); err != nil {
		t.Fatal(err)
	}

	_, err := h.svc.Attach(context.Background(), session.ID, 0, app.Size{}, false)

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "SESS_003" {
		t.Fatalf("err = %v, want SESS_003 for a stopped session", err)
	}
}

// What breaks this: a full disk that drops every change to the sessions, and
// nobody told until a restart brings back what they were.
func TestSavesThatFailAreToldUntilOneLands(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	h.store.refuses = errors.New("no space left on device")
	if _, err := h.svc.OpenWindow(t.Context(), session.ID, app.WindowInput{}); err != nil {
		t.Fatalf("a change was refused for a save that failed: %v", err)
	}
	since, err := h.svc.SavesFailing()
	if !errors.Is(err, h.store.refuses) || since.IsZero() {
		t.Fatalf("saves failing since %v: %v", since, err)
	}

	h.store.refuses = nil
	if _, err := h.svc.OpenWindow(t.Context(), session.ID, app.WindowInput{}); err != nil {
		t.Fatal(err)
	}
	if since, err := h.svc.SavesFailing(); err != nil || !since.IsZero() {
		t.Fatalf("still failing since %v: %v", since, err)
	}
	if len(h.store.sessions) != 1 || len(h.store.sessions[0].Windows) != 3 {
		t.Fatalf("stored = %+v", h.store.sessions)
	}
}

func TestTheSessionMapIsPersistedOnEveryChange(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	before := h.store.saves

	if _, err := h.svc.OpenWindow(context.Background(), session.ID, app.WindowInput{}); err != nil {
		t.Fatal(err)
	}

	if h.store.saves <= before {
		t.Fatal("a change to a session is written through, so a restarted runner knows about it")
	}
	if len(h.store.sessions) != 1 || h.store.sessions[0].ID != session.ID {
		t.Fatalf("stored = %+v", h.store.sessions)
	}
}

// The stages are what the console draws while a session starts, so their
// order is the contract: each starts, then lands, before the next begins.
func TestCreateReportsEachStageAsItStartsAndLands(t *testing.T) {
	h := newFakeHarness(t)
	var seen []string
	_, err := h.svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude,
		Progress: func(ev domain.StageEvent) {
			state := "started"
			if ev.Done {
				state = "landed"
			}
			seen = append(seen, string(ev.Stage)+":"+state)
		},
	})
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	// The terminal leads: it is made before the repository is there, which is
	// what lets a console attach while the clone is still running.
	want := []string{
		"terminal:started", "terminal:landed",
		"clone:started", "clone:landed",
		"worktree:started", "worktree:landed",
		"agent:started", "agent:landed",
	}
	if strings.Join(seen, " ") != strings.Join(want, " ") {
		t.Fatalf("stages = %v, want %v", seen, want)
	}
}

// What breaks this: Try again, a stop and a close of the session all waiting,
// for as long as the runner lives, for a create a bug stopped.
func TestACreateThatPanickedCanBeSentAgainAndClosed(t *testing.T) {
	h := newFakeHarness(t)
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	in := app.CreateInput{
		ID: "s-1", Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude,
		Progress: func(ev domain.StageEvent) {
			if ev.Stage == domain.StageWorktree {
				panic("bug")
			}
		},
	}
	func() {
		defer func() {
			if recover() == nil {
				t.Error("the panic did not reach whoever ran the create")
			}
		}()
		_, _ = h.svc.Create(ctx, in)
	}()

	if up, err := h.terminals.Has(ctx, "opp-s-1"); err != nil || up {
		t.Fatalf("the terminal of a create that panicked: up %v, err %v; want it gone", up, err)
	}
	in.Progress = nil
	if _, err := h.svc.Create(ctx, in); err != nil {
		t.Fatalf("the create sent again: %v", err)
	}
	if _, err := h.svc.Close(ctx, "s-1", app.CloseInput{Force: true}); err != nil {
		t.Fatalf("close: %v", err)
	}
}

// A failure is reported by the caller as `session.failed`; what the stages
// say is which one it was — the last to start, and it never lands.
func TestCreateThatFailsLeavesTheFailingStageUnlanded(t *testing.T) {
	h := newFakeHarness(t)
	h.worktrees.EnsureErr = domain.ErrWorktree.WithDetail("clone refused")
	var seen []domain.StageEvent
	_, err := h.svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		Progress: func(ev domain.StageEvent) { seen = append(seen, ev) },
	})
	if err == nil {
		t.Fatal("create succeeded over a failed clone")
	}
	// The terminal landed, then the clone started and never landed: the stage
	// that started last is the one that failed.
	var names []string
	for _, ev := range seen {
		state := "started"
		if ev.Done {
			state = "landed"
		}
		names = append(names, string(ev.Stage)+":"+state)
	}
	want := []string{"terminal:started", "terminal:landed", "clone:started"}
	if strings.Join(names, " ") != strings.Join(want, " ") {
		t.Fatalf("stages = %v, want %v", names, want)
	}
}

// The clone of a repository this host has never held is a download, which on a
// large repository is the slow part of a first session; the console says so.
// A later session on the same repository fetches, and must not say it.
func TestTheFirstCloneOfARepositoryOnAHostIsReportedAsADownload(t *testing.T) {
	h := newFakeHarness(t)
	download := func(sessionID string) bool {
		var clone *domain.StageEvent
		_, err := h.svc.Create(context.Background(), app.CreateInput{
			ID: sessionID, Repo: "jordi/oppenheimer",
			Remote: "https://github.test/jordi/oppenheimer.git", BaseBranch: "main",
			Progress: func(ev domain.StageEvent) {
				if ev.Stage == domain.StageClone && !ev.Done {
					clone = &ev
				}
			},
		})
		if err != nil {
			t.Fatal(err)
		}
		if clone == nil {
			t.Fatal("the clone stage never started")
		}
		return clone.Download
	}

	if !download("11111111-1111-4111-8111-111111111111") {
		t.Fatal("the first session on a repository was not reported as a download")
	}
	if download("22222222-2222-4222-8222-222222222222") {
		t.Fatal("a session on a repository already here was reported as a download")
	}
}

// A PNG header is all the sniffing reads.
var png = []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")

const fileCommand = "0b6f3f7e-5a3c-4c8e-9a4f-2f1d8c9b7a61"

func TestPasteFileSavesItAndPastesItsPathIntoTheWindow(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)

	path, err := h.svc.PasteFile(context.Background(), session.ID, 0, fileCommand, "image/png", png)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(path, "/"+session.ID+"/"+fileCommand+".png") {
		t.Fatalf("path = %q: named by the command id, under the session", path)
	}
	if got := h.files.Saved[session.ID][fileCommand+".png"]; string(got) != string(png) {
		t.Fatal("the bytes were not the ones saved")
	}
	if len(h.terminals.Pastes) != 1 || h.terminals.Pastes[0] != path+" " {
		t.Fatalf("pastes = %q, want the path and a space, pasted rather than typed", h.terminals.Pastes)
	}
}

func TestPasteFileTakesAPDFAndTextUnderTheirOwnExtensions(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)

	files := []struct{ command, mediaType, data, ext string }{
		{fileCommand, "application/pdf", "%PDF-1.7\n", ".pdf"},
		{"0198c0de-0000-7000-8000-00000000000b", "text/markdown", "# Notes\n", ".md"},
	}
	for _, f := range files {
		path, err := h.svc.PasteFile(context.Background(), session.ID, 0, f.command, f.mediaType, []byte(f.data))
		if err != nil {
			t.Fatalf("%s: %v", f.mediaType, err)
		}
		if !strings.HasSuffix(path, "/"+f.command+f.ext) {
			t.Fatalf("%s: path = %q, want it named by the command id with %s", f.mediaType, path, f.ext)
		}
	}
	if len(h.terminals.Pastes) != 2 {
		t.Fatalf("pastes = %q", h.terminals.Pastes)
	}
}

func TestPasteFileRefusesWhatIsNotTheImageItClaims(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)

	cases := map[string]struct {
		command, mediaType string
		data               []byte
		code               string
	}{
		"bytes that are not the type":    {fileCommand, "image/jpeg", png, "SESS_005"},
		"a type no agent reads":          {fileCommand, "image/svg+xml", []byte("<svg/>"), "SESS_005"},
		"a script labelled as text":      {fileCommand, "text/plain", []byte("#!/bin/sh\nrm -rf ~\n"), "SESS_005"},
		"an executable labelled as text": {fileCommand, "text/plain", []byte("\x7fELF\x02\x01\x01\x00"), "SESS_005"},
		"a window that does not exist":   {fileCommand, "image/png", png, "SESS_001"},
	}
	for name, c := range cases {
		window := 0
		if name == "a window that does not exist" {
			window = 7
		}
		_, err := h.svc.PasteFile(context.Background(), session.ID, window, c.command, c.mediaType, c.data)
		var prob *problem.Error
		if !errors.As(err, &prob) || prob.Code != c.code {
			t.Fatalf("%s: err = %v, want %s", name, err, c.code)
		}
	}
	if len(h.files.Saved) != 0 || len(h.terminals.Pastes) != 0 {
		t.Fatal("a refused file must leave nothing behind")
	}
}

func TestPasteFileRefusesAStoppedSession(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	if _, err := h.svc.Stop(context.Background(), session.ID); err != nil {
		t.Fatal(err)
	}

	_, err := h.svc.PasteFile(context.Background(), session.ID, 0, fileCommand, "image/png", png)
	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "SESS_003" {
		t.Fatalf("err = %v, want SESS_003", err)
	}
}

func TestAPasteThatDoesNotLandTakesItsFileWithIt(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	h.terminals.FailPaste = true

	if _, err := h.svc.PasteFile(context.Background(), session.ID, 0, fileCommand, "image/png", png); err == nil {
		t.Fatal("a paste into a window that went away must fail")
	}
	if len(h.files.Saved[session.ID]) != 0 {
		t.Fatalf("the file stayed behind: %v", h.files.Saved[session.ID])
	}
}

func TestStoppingDropsTheSessionsImages(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	if _, err := h.svc.PasteFile(context.Background(), session.ID, 0, fileCommand, "image/png", png); err != nil {
		t.Fatal(err)
	}

	if _, err := h.svc.Stop(context.Background(), session.ID); err != nil {
		t.Fatal(err)
	}
	if len(h.files.Saved[session.ID]) != 0 {
		t.Fatal("nothing reads a file once the tmux session is gone; stopping must drop them")
	}
}

func TestCreateSavesTheFirstTasksImagesAndNamesThemInTheLaunch(t *testing.T) {
	h := newFakeHarness(t)

	session, err := h.svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude,
		Launch: domain.Launch{Permission: "ask", Prompt: "fix this"},
		Files:  []app.CreateFile{{ID: fileCommand, MediaType: "image/png", Data: png}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if got := h.files.Saved[session.ID][fileCommand+".png"]; string(got) != string(png) {
		t.Fatal("the attached file was not saved under the session")
	}
	// The agent is launched into the pane that already exists, not handed to
	// tmux at creation, so the task and its files are in that launch.
	command := h.terminals.Launches[session.Target(0)].Command
	if !strings.Contains(command, "fix this") || !strings.Contains(command, "/"+session.ID+"/"+fileCommand+".png") {
		t.Fatalf("command = %q, want the task followed by the file's path", command)
	}
	if session.Launch.Prompt != "fix this" {
		t.Fatalf("stored prompt = %q: a restart must not name files that are gone", session.Launch.Prompt)
	}
}

func TestCreateRefusesAttachedImagesThatAreNotWhatTheyClaim(t *testing.T) {
	h := newFakeHarness(t)

	_, err := h.svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude, Launch: domain.Launch{Prompt: "look"},
		Files: []app.CreateFile{{ID: fileCommand, MediaType: "image/jpeg", Data: png}},
	})
	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "SESS_005" {
		t.Fatalf("err = %v, want SESS_005", err)
	}
	if len(h.worktrees.Paths) != 0 || len(h.files.Saved) != 0 {
		t.Fatal("a refused file must be refused before anything is made")
	}
}

func TestCreateRefusesImagesWithNoTaskToCarryThem(t *testing.T) {
	h := newFakeHarness(t)

	_, err := h.svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude,
		Files: []app.CreateFile{{ID: fileCommand, MediaType: "image/png", Data: png}},
	})
	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "SESS_002" {
		t.Fatalf("err = %v, want the invalid-input refusal", err)
	}
}

func TestCloseDropsTheSessionsImages(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	if _, err := h.svc.PasteFile(context.Background(), session.ID, 0, fileCommand, "image/png", png); err != nil {
		t.Fatal(err)
	}

	if _, err := h.svc.Close(context.Background(), session.ID, app.CloseInput{Force: true}); err != nil {
		t.Fatal(err)
	}
	if len(h.files.Saved[session.ID]) != 0 || len(h.files.Discarded) == 0 {
		t.Fatalf("discarded = %v, want the session's files dropped on close", h.files.Discarded)
	}
}

func TestRunningNamesOnlyTheRunnersLiveTmuxSessionsAndChangesNothing(t *testing.T) {
	h := newFakeHarness(t)
	live := h.open(t)
	gone := h.open(t)
	ctx := context.Background()
	if err := h.terminals.Kill(ctx, gone.TmuxName()); err != nil {
		t.Fatal(err)
	}
	// The user's own tmux session is not ours to count, or to end.
	if err := h.terminals.Create(ctx, "work", "/home/jordi", "", nil); err != nil {
		t.Fatal(err)
	}
	saves := h.store.saves

	running, err := h.svc.Running(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(running) != 1 || running[0] != live.TmuxName() {
		t.Fatalf("running = %v, want only %s", running, live.TmuxName())
	}
	if h.store.saves != saves {
		t.Fatal("Running must not write the session map: uninstall asks it while the daemon may be writing")
	}
}

func TestEndAllKillsOurSessionsKeepsTheirCheckoutsAndLeavesTheUsersAlone(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	ctx := context.Background()
	if err := h.terminals.Create(ctx, "work", "/home/jordi", "", nil); err != nil {
		t.Fatal(err)
	}

	ended, err := h.svc.EndAll(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(ended) != 1 || ended[0] != session.TmuxName() {
		t.Fatalf("ended = %v", ended)
	}
	if has, _ := h.terminals.Has(ctx, "work"); !has {
		t.Fatal("a tmux session without the runner's prefix must survive")
	}
	stopped, _ := h.svc.Get(session.ID)
	if stopped.State != domain.StateStopped {
		t.Fatalf("state = %q, want stopped", stopped.State)
	}
	if _, ok := h.worktrees.Paths[stopped.Worktree]; !ok {
		t.Fatal("ending a session must leave its checkout on disk")
	}
	if running, _ := h.svc.Running(ctx); len(running) != 0 {
		t.Fatalf("still running after EndAll: %v", running)
	}
}

func TestRunningOnAHostWithoutTmuxIsEmpty(t *testing.T) {
	h := newFakeHarness(t)
	h.terminals.Missing = true

	running, err := h.svc.Running(context.Background())
	if err != nil || len(running) != 0 {
		t.Fatalf("running = %v, err = %v", running, err)
	}
}

// gateRecorder is a LaunchGate that records what it held and whether each
// hold was released before the next began.
type gateRecorder struct {
	held     []string
	released int
}

func (g *gateRecorder) Hold(_ context.Context, command string) func() {
	g.held = append(g.held, command)
	return func() { g.released++ }
}

func TestCreateAndRestartWaitOnTheAgentsUpdate(t *testing.T) {
	h := newFakeHarness(t)
	gate := &gateRecorder{}
	svc, err := app.New(app.Options{
		Terminals: h.terminals, Worktrees: h.worktrees, Classifier: manifest.New(manifest.Options{}),
		Store: &memoryStore{}, Publisher: h.events, Files: h.files,
		Places: fake.NewPlaces(), Layout: domain.Layout{Root: "/home/jordi/oppenheimer"}, Gate: gate,
	})
	if err != nil {
		t.Fatal(err)
	}
	session, err := svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude,
	})
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	if err := h.terminals.Kill(context.Background(), session.TmuxName()); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Restart(context.Background(), session.ID); err != nil {
		t.Fatalf("restart: %v", err)
	}
	if len(gate.held) != 2 || gate.held[0] != "claude" || gate.held[1] != "claude" || gate.released != 2 {
		t.Fatalf("held %v, released %d; want claude held and released for the create and the restart", gate.held, gate.released)
	}
}

// openTwo opens a session over two repositories: the web app first, where
// the session is named, and its API beside it.
func (h *fakeHarness) openTwo(t *testing.T) domain.Session {
	t.Helper()
	session, err := h.svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/web", Remote: "https://github.test/jordi/web.git", BaseBranch: "main",
		CheckoutID: "c-web", GithubRepoID: 1, Agent: domain.AgentClaude,
		More: []app.CheckoutInput{{
			Repo: "jordi/api", Remote: "https://github.test/jordi/api.git", BaseBranch: "develop",
			CheckoutID: "c-api", GithubRepoID: 2,
		}},
	})
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	return session
}

// A session over several repositories gets a worktree of each, side by side
// in its folder on its one branch, and its agent starts in that folder, so
// it sees every repository it was given.
func TestCreateOverTwoRepositoriesChecksOutEachAndStartsAboveThem(t *testing.T) {
	h := newFakeHarness(t)

	session := h.openTwo(t)

	checkouts := session.Checkouts()
	if len(checkouts) != 2 || checkouts[0].Repo != "jordi/web" || checkouts[1].Repo != "jordi/api" {
		t.Fatalf("checkouts = %+v", checkouts)
	}
	for _, checkout := range checkouts {
		if filepath.Dir(checkout.Worktree) != session.Dir {
			t.Fatalf("%s is at %q, not in the session's folder %q", checkout.Repo, checkout.Worktree, session.Dir)
		}
		if branch := h.worktrees.Paths[checkout.Worktree]; branch != session.Branch {
			t.Fatalf("%s is on %q, want %q", checkout.Repo, branch, session.Branch)
		}
	}
	got := h.worktrees.FetchedRefs()
	slices.Sort(got)
	if !slices.Equal(got, []string{"develop", "main"}) {
		t.Fatalf("fetched %v, want each checkout's own base", got)
	}
	if launched := h.terminals.Launches[session.Target(0)]; launched.Dir != session.Dir || session.Cwd() != session.Dir {
		t.Fatalf("window 0 launched in %q, want the session's folder %q", launched.Dir, session.Dir)
	}
}

// Two checkouts that would land in one directory, or one repository checked
// out twice on one branch, are refused before anything is made.
func TestCreateRefusesTwoCheckoutsThatWouldCollide(t *testing.T) {
	for _, tc := range []struct {
		name string
		more app.CheckoutInput
	}{
		{"the same directory", app.CheckoutInput{Repo: "other/oppenheimer"}},
		{"the same directory, by case", app.CheckoutInput{Repo: "jordi/api", Directory: "Oppenheimer"}},
		{"the same repository", app.CheckoutInput{Repo: "Jordi/Oppenheimer", Directory: "again"}},
		{"an unusable repository", app.CheckoutInput{Repo: "../escape"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := newFakeHarness(t)
			_, err := h.svc.Create(context.Background(), app.CreateInput{
				Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
				Agent: domain.AgentClaude, More: []app.CheckoutInput{tc.more},
			})
			var prob *problem.Error
			if !errors.As(err, &prob) || prob.Code != domain.ErrInvalidInput.Code {
				t.Fatalf("err = %v, want %s", err, domain.ErrInvalidInput.Code)
			}
			if len(h.worktrees.FetchedRefs()) != 0 || len(h.worktrees.Paths) != 0 {
				t.Fatal("a refused create touched git")
			}
		})
	}
}

// A commit made off the session's branch is in no push of it. Regresses if the
// worktree goes once the push is through, or when git could not say: the commit
// then goes with it and the session reads closed with nothing lost.
func TestCloseKeepsACommitThatIsNotOnTheBranch(t *testing.T) {
	for name, arrange := range map[string]func(*fake.Worktrees, string){
		"commits that are not on":               func(w *fake.Worktrees, path string) { w.StrayPaths[path] = true },
		"could not be checked for commits that": func(w *fake.Worktrees, path string) { w.StrayErr[path] = errors.New("timed out") },
	} {
		t.Run(name, func(t *testing.T) {
			h := newFakeHarness(t)
			session := h.open(t)
			arrange(h.worktrees, session.Worktree)

			kept, err := h.svc.Close(t.Context(), session.ID, app.CloseInput{Push: true})

			var prob *problem.Error
			if !errors.As(err, &prob) || prob.Code != domain.ErrPushRejected.Code ||
				!strings.Contains(prob.Detail, name) || !strings.Contains(prob.Detail, session.Branch) {
				t.Fatalf("err = %v, want GIT_003 saying %q", err, name)
			}
			if !kept.Dirty || kept.Unpushed || kept.State != domain.StateStopped {
				t.Fatalf("session = %+v", kept)
			}
			if !h.worktrees.Exists(session.Worktree) {
				t.Fatal("the worktree with the commit must still be there")
			}

			forced, err := h.svc.Close(t.Context(), session.ID, app.CloseInput{Push: true, Force: true})
			if err != nil || forced.State != domain.StateClosed || h.worktrees.Exists(session.Worktree) {
				t.Fatalf("a close that accepts the loss = %q, %v", forced.State, err)
			}
		})
	}
}

// Closing a session over several repositories pushes the branch from each
// and removes every worktree; one with unsaved work keeps them all, and the
// detail says where.
func TestCloseOverTwoRepositoriesPushesEachAndKeepsAllWhenOneIsDirty(t *testing.T) {
	h := newFakeHarness(t)
	session := h.openTwo(t)
	api := session.More[0].Worktree
	h.worktrees.DirtyPaths[api] = true

	kept, err := h.svc.Close(context.Background(), session.ID, app.CloseInput{Push: true})

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "GIT_003" || !strings.Contains(prob.Detail, api) ||
		!strings.Contains(prob.Detail, session.Worktree) {
		t.Fatalf("err = %v, want GIT_003 naming both worktrees", err)
	}
	if !kept.Dirty || kept.State != domain.StateStopped {
		t.Fatalf("session = %+v", kept)
	}
	for _, checkout := range session.Checkouts() {
		if _, ok := h.worktrees.Paths[checkout.Worktree]; !ok {
			t.Fatalf("%s was removed while another checkout held unsaved work", checkout.Worktree)
		}
	}

	delete(h.worktrees.DirtyPaths, api)
	closed, err := h.svc.Close(context.Background(), session.ID, app.CloseInput{Push: true})
	if err != nil || closed.State != domain.StateClosed {
		t.Fatalf("close = %q, %v; want closed", closed.State, err)
	}
	if len(h.worktrees.Paths) != 0 {
		t.Fatalf("worktrees left after close: %v", h.worktrees.Paths)
	}
	if n := len(h.worktrees.PushedFor); n != 4 { // both checkouts, on each close
		t.Fatalf("pushed %d times, want each checkout on each close", n)
	}
}

// The same for a commit off the branch in the second of them: the detail names
// that checkout, with the changes in the first, so one look says all there is.
func TestCloseOverTwoRepositoriesKeepsAllWhenOneHasAStrayCommit(t *testing.T) {
	h := newFakeHarness(t)
	session := h.openTwo(t)
	api := session.More[0].Worktree
	h.worktrees.DirtyPaths[session.Worktree] = true
	h.worktrees.StrayPaths[api] = true

	_, err := h.svc.Close(t.Context(), session.ID, app.CloseInput{Push: true})

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != domain.ErrPushRejected.Code ||
		!strings.Contains(prob.Detail, api+" has commits that are not on "+session.Branch) ||
		!strings.Contains(prob.Detail, session.Worktree+" has uncommitted changes") {
		t.Fatalf("err = %v, want GIT_003 saying what each checkout holds", err)
	}
	if len(h.worktrees.Paths) != 2 {
		t.Fatalf("worktrees left: %v, want both", h.worktrees.Paths)
	}
}

// A checkout deleted by hand has no HEAD left to ask about, so git failing in
// a folder that is not there keeps no session. A push that fails does: nobody
// saw its branch leave, and the store may hold the only copy.
func TestCloseOfACheckoutThatIsNoLongerThere(t *testing.T) {
	for name, tc := range map[string]struct {
		pushErr error
		want    domain.State
	}{
		"pushed":     {want: domain.StateClosed},
		"not pushed": {pushErr: errors.New("no such directory"), want: domain.StateStopped},
	} {
		t.Run(name, func(t *testing.T) {
			h := newFakeHarness(t)
			session := h.openTwo(t)
			gone := session.More[0].Worktree
			delete(h.worktrees.Paths, gone)
			h.worktrees.StrayErr[gone] = errors.New("no such directory")
			h.worktrees.PushErr = tc.pushErr

			closed, err := h.svc.Close(t.Context(), session.ID, app.CloseInput{Push: true})
			if closed.State != tc.want || (err != nil) != (tc.pushErr != nil) {
				t.Fatalf("close = %q, %v; want %q", closed.State, err, tc.want)
			}
		})
	}
}

// Everything that keeps one checkout is said at once. Regresses if a person
// pushes the commit, deletes again and only then hears of the rest.
func TestCloseSaysEverythingThatKeepsOneCheckout(t *testing.T) {
	h := newFakeHarness(t)
	session := h.open(t)
	h.worktrees.DirtyPaths[session.Worktree] = true
	h.worktrees.StrayPaths[session.Worktree] = true
	h.worktrees.PushErr = errors.New("no network")

	_, err := h.svc.Close(t.Context(), session.ID, app.CloseInput{Push: true})

	detail := problem.From(err).Detail
	for _, reason := range []string{"uncommitted changes", "commits that are not on", "could not be pushed"} {
		if !strings.Contains(detail, reason) {
			t.Errorf("detail = %q, want it to say %q", detail, reason)
		}
	}
}

// The first checkout is what says a session is still on the host: with it
// deleted by hand the session is over. The other checkout is still on disk and
// may hold work nobody pushed, so it is kept, not removed with the session.
func TestCloseOverTwoRepositoriesWhoseFirstWasDeletedKeepsTheRest(t *testing.T) {
	h := newFakeHarness(t)
	session := h.openTwo(t)
	delete(h.worktrees.Paths, session.Worktree)
	h.worktrees.DirtyPaths[session.More[0].Worktree] = true

	closed, err := h.svc.Close(context.Background(), session.ID, app.CloseInput{Push: true})
	if err != nil || closed.State != domain.StateClosed {
		t.Fatalf("close = %q, %v; want closed", closed.State, err)
	}
	if _, ok := h.worktrees.Paths[session.More[0].Worktree]; !ok {
		t.Fatal("the second checkout was removed with work in it")
	}
}

// Restart reaches the same path, and must not cost the surviving checkout
// its edits either.
func TestRestartOverTwoRepositoriesWhoseFirstWasDeletedKeepsTheRest(t *testing.T) {
	h := newFakeHarness(t)
	session := h.openTwo(t)
	if _, err := h.svc.Stop(context.Background(), session.ID); err != nil {
		t.Fatal(err)
	}
	delete(h.worktrees.Paths, session.Worktree)
	h.worktrees.DirtyPaths[session.More[0].Worktree] = true

	if _, err := h.svc.Restart(context.Background(), session.ID); err == nil {
		t.Fatal("restart of a session whose first checkout is gone must not succeed")
	}
	if _, ok := h.worktrees.Paths[session.More[0].Worktree]; !ok {
		t.Fatal("restart removed the second checkout and the work in it")
	}
}

// Stopping a Hermes session ends its turn first: `hermes chat` is a client of
// Hermes' gateway, which keeps working when its terminal goes, so the runner
// types the catalog's quit lines (`/stop`, `/quit`) before the kill. An agent
// with none (Claude Code) has nothing typed. Regression: a session read
// Stopped while Hermes went on running commands in its worktree.
func TestStoppingAHermesSessionEndsItsTurnBeforeTheTerminal(t *testing.T) {
	h := newFakeHarness(t)
	hermes, err := h.svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentHermes,
	})
	if err != nil {
		t.Fatal(err)
	}
	claude := h.open(t)

	if _, err := h.svc.Stop(context.Background(), hermes.ID); err != nil {
		t.Fatal(err)
	}
	if typed := h.terminals.Screens[hermes.Target(0)]; !strings.HasSuffix(typed, "/stop\r/quit\r") {
		t.Fatalf("typed into Hermes = %q, want /stop and /quit, each sent, before the kill", typed)
	}
	if _, err := h.svc.Stop(context.Background(), claude.ID); err != nil {
		t.Fatal(err)
	}
	if typed := h.terminals.Screens[claude.Target(0)]; strings.Contains(typed, "/quit") {
		t.Fatalf("typed into Claude Code = %q, want nothing before its kill", typed)
	}
}

// slowTerminals holds the first Kill, or the first Create, of a session until
// release: a command overtaken by another.
type slowTerminals struct {
	*fake.Terminals
	arrived, release chan struct{}
	held             atomic.Bool
	holdCreate       bool
}

func (s *slowTerminals) hold(this bool) {
	if this && s.held.CompareAndSwap(false, true) {
		close(s.arrived)
		<-s.release
	}
}

func (s *slowTerminals) Kill(ctx context.Context, name string) error {
	s.hold(!s.holdCreate)
	return s.Terminals.Kill(ctx, name)
}

func (s *slowTerminals) Create(ctx context.Context, name, dir, command string, env map[string]string) error {
	s.hold(s.holdCreate)
	return s.Terminals.Create(ctx, name, dir, command, env)
}

// A session closed while another command was still at work on it ends closed,
// and stays so: the close waits for that command, then has the last word.
// The regression this guards: the late command stored its own copy, so a
// closed child came back as stopped, and a restart left an agent running in a
// worktree that is gone.
func TestALateCommandDoesNotReopenAClosedSession(t *testing.T) {
	ctx := context.Background()
	for name, late := range map[string]func(*app.Service, string) (domain.Session, error){
		"stop":    func(s *app.Service, id string) (domain.Session, error) { return s.Stop(ctx, id) },
		"restart": func(s *app.Service, id string) (domain.Session, error) { return s.Restart(ctx, id) },
	} {
		t.Run(name, func(t *testing.T) {
			events, terminals := &recorder{}, fake.NewTerminals()
			slow := &slowTerminals{
				Terminals: terminals, arrived: make(chan struct{}), release: make(chan struct{}), holdCreate: name == "restart",
			}
			places := fake.NewPlaces()
			places.SetFolder("/home/jordi/notes", true)
			store := &memoryStore{sessions: []domain.Session{{
				ID: creatingID, State: domain.StateWorking, Place: domain.PlaceFolder, Folder: "/home/jordi/notes",
				Agent: domain.AgentClaude,
			}}}
			svc, err := app.New(app.Options{
				Terminals: slow, Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
				Store: store, Publisher: events, Files: fake.NewFiles(), Places: places,
				Layout: domain.Layout{Root: "/home/jordi/oppenheimer"},
			})
			if err != nil {
				t.Fatal(err)
			}

			done := make(chan domain.Session)
			go func() {
				session, _ := late(svc, creatingID)
				done <- session
			}()
			<-slow.arrived
			closed := make(chan error)
			go func() {
				_, err := svc.Close(ctx, creatingID, app.CloseInput{Force: true})
				closed <- err
			}()
			close(slow.release)
			<-done
			if err := <-closed; err != nil {
				t.Fatal(err)
			}

			if got, _ := svc.Get(creatingID); got.State != domain.StateClosed {
				t.Fatalf("the closed session is %s", got.State)
			}
			if last := events.states[len(events.states)-1]; last != domain.StateClosed {
				t.Fatalf("published %q, want closed last", events.states)
			}
			if names, _ := terminals.List(ctx); len(names) != 0 {
				t.Fatalf("terminals still up: %v", names)
			}
		})
	}
}

// meetingWorktrees is a git whose clones, and then whose checkouts, each wait
// for the other repository's to have begun.
type meetingWorktrees struct {
	*fake.Worktrees
	clones, checkouts sync.WaitGroup
}

func meet(at *sync.WaitGroup) error {
	at.Done()
	met := make(chan struct{})
	go func() { at.Wait(); close(met) }()
	select {
	case <-met:
		return nil
	case <-time.After(5 * time.Second):
		return errors.New("the other repository's had not begun")
	}
}

func (w *meetingWorktrees) Ensure(ctx context.Context, repo domain.Repository, remote, ref string) error {
	if err := meet(&w.clones); err != nil {
		return err
	}
	return w.Worktrees.Ensure(ctx, repo, remote, ref)
}

func (w *meetingWorktrees) Add(ctx context.Context, repo domain.Repository, path, branch, base, from string, newBranch bool) error {
	if err := meet(&w.checkouts); err != nil {
		return err
	}
	return w.Worktrees.Add(ctx, repo, path, branch, base, from, newBranch)
}

// A session over two repositories clones both at once and checks both out at
// once. Regresses if one waits for the other: a person waits for the sum of the
// downloads.
func TestCreateGetsTwoRepositoriesReadyTogether(t *testing.T) {
	git := &meetingWorktrees{Worktrees: fake.NewWorktrees()}
	git.clones.Add(2)
	git.checkouts.Add(2)
	h := newFakeHarnessWith(t, git)

	h.openTwo(t)
}
