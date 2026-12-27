package app_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/state"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

const firstTask = "fix the empty wallet"

// host is what outlives a runner process: its tmux server, its disk and the
// session map on it. boot starts a runner over them.
type host struct {
	terminals *fake.Terminals
	worktrees *fake.Worktrees
	files     *fake.Files
	dir       string
	events    *recorder
}

func newHost(t *testing.T) *host {
	return &host{
		terminals: fake.NewTerminals(), worktrees: fake.NewWorktrees(), files: fake.NewFiles(), dir: t.TempDir(),
	}
}

func (h *host) boot(t *testing.T, git app.Worktrees) *app.Service {
	t.Helper()
	h.events = &recorder{}
	svc, err := app.New(app.Options{
		Terminals: h.terminals, Worktrees: git, Classifier: manifest.New(manifest.Options{}),
		Store: state.New(state.Options{Dir: h.dir}), Places: fake.NewPlaces(), Files: h.files, Publisher: h.events,
		Layout: domain.Layout{Root: "/home/jordi/oppenheimer"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Adopt(context.Background()); err != nil {
		t.Fatal(err)
	}
	return svc
}

func taskInput() app.CreateInput {
	in := createInput()
	in.Owner, in.Launch.Prompt = "acct_a", firstTask
	in.Launch.Conversation = creatingID
	return in
}

// killedMidClone is a host whose runner was killed while it cloned for a
// create: the terminal is there, the checkout is not.
func killedMidClone(t *testing.T, in app.CreateInput) *host {
	t.Helper()
	h := newHost(t)
	git := &gatedGit{Worktrees: fake.NewWorktrees(), release: make(chan struct{})}
	svc := h.boot(t, git)
	go func() { _, _ = svc.Create(context.Background(), in) }()
	deadline := time.Now().Add(2 * time.Second)
	for {
		if alive, _ := h.terminals.Has(context.Background(), domain.Prefix+in.ID); alive {
			return h
		}
		if time.Now().After(deadline) {
			t.Fatal("the create never made its terminal")
		}
		time.Sleep(time.Millisecond)
	}
}

func (h *host) launched(t *testing.T) string {
	t.Helper()
	return h.terminals.Launches[domain.Prefix+creatingID+":0"].Command
}

// A create sent again after the runner was killed mid-create makes the
// session. The regression this guards: the terminal the first attempt made
// was still there, tmux refused a second of its name, and every retry failed.
func TestACreateSentAgainTakesOverTheTerminalAKilledRunnerLeft(t *testing.T) {
	h := killedMidClone(t, taskInput())
	svc := h.boot(t, h.worktrees)

	session, err := svc.Create(context.Background(), taskInput())
	if err != nil {
		t.Fatalf("create sent again: %v", err)
	}
	if session.State != domain.StateStarting || !strings.Contains(h.launched(t), firstTask) {
		t.Fatalf("session is %s, launched %q; want it started on its first task", session.State, h.launched(t))
	}
}

// Restart finishes a create the runner's own restart cut short, first task
// and all. The control plane had been told the session started, so it does
// not send the create again: it records the session stopped and offers
// Restart. The regression this guards: the runner had written nothing down,
// so the restart answered closed and the task was lost.
func TestRestartFinishesACreateCutShort(t *testing.T) {
	h := killedMidClone(t, taskInput())
	svc := h.boot(t, h.worktrees)
	if len(svc.List()) != 0 {
		t.Fatal("a session cut short mid-create is listed, so a hello would claim it runs")
	}
	if orphans, _ := svc.Orphans(context.Background()); len(orphans) != 0 {
		t.Fatalf("orphans = %v; the runner knows whose terminal it is", orphans)
	}

	session, err := svc.ForAccount("acct_a", nil).Restart(context.Background(), creatingID)
	if err != nil {
		t.Fatalf("restart: %v", err)
	}
	if session.State != domain.StateStarting || h.worktrees.Paths[session.Worktree] != session.Branch {
		t.Fatalf("session is %s with worktrees %v, want it started in its checkout", session.State, h.worktrees.Paths)
	}
	if got := h.launched(t); !strings.Contains(got, firstTask) || strings.Contains(got, "--resume") {
		t.Fatalf("launched %q, want a first start on the first task", got)
	}
	// Finished, it is a session like any other for the next runner too.
	after := h.boot(t, h.worktrees)
	if listed := after.List(); len(listed) != 1 || !listed[0].State.Live() || listed[0].Unfinished != nil {
		t.Fatalf("after the next restart the host holds %+v", listed)
	}
}

// A runner told to stop (an update) cancels the creates it was running, and
// that is no verdict on them: they are finished the same way.
func TestRestartFinishesACreateAStoppingRunnerCancelled(t *testing.T) {
	h := newHost(t)
	git := &cancelledGit{Worktrees: h.worktrees, cloning: make(chan struct{})}
	svc := h.boot(t, git)
	ctx, stop := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		_, err := svc.Create(ctx, taskInput())
		done <- err
	}()
	<-git.cloning
	stop()
	if err := <-done; err == nil {
		t.Fatal("a cancelled create answered a session")
	}

	next := h.boot(t, h.worktrees)
	if _, err := next.Restart(context.Background(), creatingID); err != nil {
		t.Fatalf("restart: %v", err)
	}
	if !strings.Contains(h.launched(t), firstTask) {
		t.Fatalf("launched %q without the first task", h.launched(t))
	}
}

// cancelledGit is git whose clone ends only when its context does.
type cancelledGit struct {
	*fake.Worktrees
	cloning chan struct{}
}

func (g *cancelledGit) Ensure(ctx context.Context, _ domain.Repository, _, _ string) error {
	close(g.cloning)
	<-ctx.Done()
	return domain.ErrGitAbandoned.WithCause(ctx.Err())
}

// A restart that cannot finish the create (the network is down) keeps it for
// the next one.
func TestARestartThatCannotFinishTheCreateKeepsIt(t *testing.T) {
	h := killedMidClone(t, taskInput())
	offline := &gatedGit{Worktrees: h.worktrees, release: make(chan struct{}), err: domain.ErrGitCommand.WithDetail("no network")}
	close(offline.release)
	if _, err := h.boot(t, offline).Restart(context.Background(), creatingID); err == nil {
		t.Fatal("a restart with no network answered a session")
	}

	if _, err := h.boot(t, h.worktrees).Restart(context.Background(), creatingID); err != nil {
		t.Fatalf("restart with the network back: %v", err)
	}
	if !strings.Contains(h.launched(t), firstTask) {
		t.Fatalf("launched %q without the first task", h.launched(t))
	}
}

// The files of a first task are handed over once, so what was pulled is kept
// for whoever finishes the create.
func TestTheFilesOfACreateCutShortAreStillItsOwn(t *testing.T) {
	in := taskInput()
	in.Files = []app.CreateFile{{ID: "shot", MediaType: "image/png", Data: []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")}}
	finish := map[string]func(*app.Service) error{
		"a restart": func(svc *app.Service) error {
			_, err := svc.Restart(context.Background(), creatingID)
			return err
		},
		// The link pulls no file HoldsFiles names.
		"the create sent again": func(svc *app.Service) error {
			if !svc.ForAccount("acct_a", nil).HoldsFiles(creatingID) {
				return errors.New("the runner would pull a file that was already handed over")
			}
			_, err := svc.Create(context.Background(), taskInput())
			return err
		},
	}
	for name, run := range finish {
		t.Run(name, func(t *testing.T) {
			h := killedMidClone(t, in)
			if err := run(h.boot(t, h.worktrees)); err != nil {
				t.Fatal(err)
			}
			if got := h.launched(t); !strings.Contains(got, "shot.png") || h.files.Saved[creatingID]["shot.png"] == nil {
				t.Fatalf("launched %q with files %v, want the attached one", got, h.files.Saved)
			}
		})
	}
}

// Closing a session cut short mid-create ends the terminal it left and
// forgets it, for good.
func TestCloseEndsASessionCutShortMidCreate(t *testing.T) {
	h := killedMidClone(t, taskInput())
	svc := h.boot(t, h.worktrees)

	closed, err := svc.ForAccount("acct_a", nil).Close(context.Background(), creatingID, app.CloseInput{Push: true})
	if err != nil || closed.State != domain.StateClosed {
		t.Fatalf("closed = %s, err = %v", closed.State, err)
	}
	if names, _ := h.terminals.List(context.Background()); len(names) != 0 {
		t.Fatalf("terminals still up: %v", names)
	}
	if !slices.Equal(h.events.states, []domain.State{domain.StateClosed}) {
		t.Fatalf("published %q, want [closed]", h.events.states)
	}
	if len(h.files.Discarded) == 0 {
		t.Fatal("its first task's files were kept")
	}
	if _, err := h.boot(t, h.worktrees).Restart(context.Background(), creatingID); err == nil {
		t.Fatal("a closed session was started by the next runner")
	}
}

// Another account's link can neither finish, close nor take over a create cut
// short: it answers as an id this host does not hold.
func TestACreateCutShortIsItsAccountsAlone(t *testing.T) {
	h := killedMidClone(t, taskInput())
	svc := h.boot(t, h.worktrees)
	other := svc.ForAccount("acct_b", nil)
	ctx := context.Background()

	_, restarted := other.Restart(ctx, creatingID)
	_, closed := other.Close(ctx, creatingID, app.CloseInput{})
	_, created := other.Create(ctx, taskInput())
	for name, err := range map[string]error{"restart": restarted, "close": closed, "create": created} {
		if err == nil || problem.From(err).Code != domain.ErrNotFound.Code {
			t.Errorf("%s = %v, want %s", name, err, domain.ErrNotFound.Code)
		}
	}
	if other.HoldsFiles(creatingID) {
		t.Error("another account is told of the session's files")
	}
	if alive, _ := h.terminals.Has(ctx, domain.Prefix+creatingID); !alive {
		t.Error("another account ended the session's terminal")
	}
}

// A create that failed on its own is not one to finish: the control plane is
// told, and nothing of it, its first task included, stays in the map.
func TestAFailedCreateIsForgottenOnDisk(t *testing.T) {
	h := newHost(t)
	refused := &gatedGit{Worktrees: h.worktrees, release: make(chan struct{}), err: domain.ErrGitCredential}
	close(refused.release)
	if _, err := h.boot(t, refused).Create(context.Background(), taskInput()); err == nil {
		t.Fatal("the refused clone made a session")
	}

	held, err := state.New(state.Options{Dir: h.dir}).Load()
	if err != nil || len(held) != 0 {
		t.Fatalf("the map holds %+v (err %v), want nothing", held, err)
	}
}

// Closing a session the runner lost its record of (a damaged map) ends the
// agent still running in it. The regression this guards: it answered closed
// and left the agent working where no console could see it.
func TestCloseEndsTheTerminalOfASessionThisHostForgot(t *testing.T) {
	h := newFakeHarness(t)
	ctx := context.Background()
	if err := h.terminals.Create(ctx, domain.Prefix+creatingID, "/", "claude", nil); err != nil {
		t.Fatal(err)
	}

	closed, err := h.svc.Close(ctx, creatingID, app.CloseInput{Push: true})
	if err != nil || closed.State != domain.StateClosed {
		t.Fatalf("closed = %s, err = %v", closed.State, err)
	}
	if alive, _ := h.terminals.Has(ctx, domain.Prefix+creatingID); alive {
		t.Fatal("the session is answered closed and its agent still runs")
	}
}

// A restart of one is no order to end anything: while its agent runs it is
// refused, and neither ended nor called closed.
func TestRestartLeavesARunningSessionThisHostForgot(t *testing.T) {
	h := newFakeHarness(t)
	ctx := context.Background()
	if err := h.terminals.Create(ctx, domain.Prefix+creatingID, "/", "claude", nil); err != nil {
		t.Fatal(err)
	}

	if _, err := h.svc.Restart(ctx, creatingID); err == nil {
		t.Fatal("restarted a session with no record")
	}
	if alive, _ := h.terminals.Has(ctx, domain.Prefix+creatingID); !alive {
		t.Fatal("a restart ended the running agent")
	}
	if len(h.events.states) != 0 {
		t.Fatalf("published %q for a session still running", h.events.states)
	}
}

// A restart asked over the link of a session with no record is refused, and
// nothing is announced: the console restarts a stopped session when it is
// opened, and an answer of closed would end a row whose work is still on disk.
func TestARestartOfASessionThisHostForgotDoesNotCloseIt(t *testing.T) {
	h := newFakeHarness(t)

	_, err := h.svc.ForAccount("acct_a", nil).Restart(context.Background(), creatingID)
	if err == nil || problem.From(err).Code != domain.ErrNotFound.Code {
		t.Fatalf("restart = %v, want %s", err, domain.ErrNotFound.Code)
	}
	if len(h.events.states) != 0 {
		t.Fatalf("published %q, want nothing", h.events.states)
	}
}

// Removing the host ends a create cut short as it ends a session: its
// terminal and its files go, and a wipe closes it and removes what it made.
func TestRemovingTheHostEndsACreateCutShort(t *testing.T) {
	for _, wipe := range []bool{false, true} {
		h := killedMidClone(t, taskInput())
		view := h.boot(t, h.worktrees).ForAccount("acct_a", nil)
		ctx := context.Background()
		end := view.EndAll
		if wipe {
			end = view.WipeAll
		}

		if ended, err := end(ctx); err != nil || len(ended) != 1 {
			t.Fatalf("wipe %v: ended %v, err %v", wipe, ended, err)
		}
		if names, _ := h.terminals.List(ctx); len(names) != 0 {
			t.Fatalf("wipe %v: terminals still up: %v", wipe, names)
		}
		if len(h.files.Discarded) == 0 {
			t.Fatalf("wipe %v: its first task's files were kept", wipe)
		}
		held, err := state.New(state.Options{Dir: h.dir}).Load()
		if err != nil || len(held) != 1 || (held[0].State == domain.StateClosed) != wipe {
			t.Fatalf("wipe %v: the map holds %+v (err %v)", wipe, held, err)
		}
	}
}

// ended hears the sessions that ended, as Children does to tell their parents.
type ended struct{ states []domain.State }

func (e *ended) SessionMoved(session domain.Session, stateChanged bool) {
	if stateChanged && !session.State.Live() {
		e.states = append(e.states, session.State)
	}
}

// cutMidClone is a runner whose create for creatingID is stuck in its clone,
// and what the create answers once it ends.
func cutMidClone(t *testing.T) (*host, *app.Service, <-chan error) {
	t.Helper()
	h := newHost(t)
	git := &cancelledGit{Worktrees: h.worktrees, cloning: make(chan struct{})}
	svc := h.boot(t, git)
	done := make(chan error, 1)
	go func() {
		_, err := svc.Create(context.Background(), taskInput())
		done <- err
	}()
	<-git.cloning
	return h, svc, done
}

// A close does not wait for the clone of a session nobody wants anymore: the
// create ends there, as no failure, and leaves nothing behind. Regresses if
// the close queues behind the create: the console's Delete then does nothing
// for as long as a stuck clone lasts. A parent agent is told of the end of its
// child, which it would otherwise wait on for ever.
func TestACloseCutsShortACreate(t *testing.T) {
	h, svc, created := cutMidClone(t)
	heard := &ended{}
	svc.Listen(heard)

	closed, err := svc.Close(t.Context(), creatingID, app.CloseInput{Push: true})
	if err != nil || closed.State != domain.StateClosed {
		t.Fatalf("closed = %s, err = %v", closed.State, err)
	}
	if err := <-created; !errors.Is(err, app.ErrCutShort) {
		t.Fatalf("the create answered %v, want ErrCutShort", err)
	}
	if up, _ := h.terminals.List(t.Context()); len(up) != 0 {
		t.Fatalf("terminals still up: %v", up)
	}
	if !slices.Equal(h.events.states, []domain.State{domain.StateClosed}) {
		t.Fatalf("published %q, want [closed]", h.events.states)
	}
	if !slices.Equal(heard.states, []domain.State{domain.StateClosed}) {
		t.Fatalf("its parent heard %q, want [closed]", heard.states)
	}
}

// A stop ends the create the same way and keeps what it takes to finish it:
// Restart starts the session on its first task. The control plane hears the
// session stopped, whoever stopped it.
func TestAStoppedCreateIsFinishedByRestart(t *testing.T) {
	h, svc, created := cutMidClone(t)
	heard := &ended{}
	svc.Listen(heard)

	stopped, err := svc.ForAccount("acct_a", nil).Stop(t.Context(), creatingID)
	if err != nil || stopped.State != domain.StateStopped {
		t.Fatalf("stopped = %s, err = %v", stopped.State, err)
	}
	if err := <-created; !errors.Is(err, app.ErrCutShort) {
		t.Fatalf("the create answered %v, want ErrCutShort", err)
	}
	if !slices.Equal(h.events.states, []domain.State{domain.StateStopped}) {
		t.Fatalf("published %q, want [stopped]", h.events.states)
	}
	if !slices.Equal(heard.states, []domain.State{domain.StateStopped}) {
		t.Fatalf("its parent heard %q, want [stopped]", heard.states)
	}

	next := h.boot(t, h.worktrees)
	if _, err := next.Restart(t.Context(), creatingID); err != nil {
		t.Fatalf("restart: %v", err)
	}
	if !strings.Contains(h.launched(t), firstTask) {
		t.Fatalf("launched %q without the first task", h.launched(t))
	}
}

// A create that begins while a command to end its session is on its way is cut
// short too, but not before it is recorded: a restart after the stop has a
// session to finish. Once that command is done, a create runs as ever.
func TestACreateBehindTheCommandThatEndsIt(t *testing.T) {
	h := newHost(t)
	svc := h.boot(t, h.worktrees)
	done := svc.Ending(creatingID)
	if _, err := svc.Create(t.Context(), taskInput()); !errors.Is(err, app.ErrCutShort) {
		t.Fatalf("the create answered %v, want ErrCutShort", err)
	}
	done()
	if _, err := svc.Restart(t.Context(), creatingID); err != nil {
		t.Fatalf("restart: %v", err)
	}
	if !strings.Contains(h.launched(t), firstTask) {
		t.Fatalf("launched %q without the first task", h.launched(t))
	}
}

// Another account can neither stop nor hurry a create that is not its own.
func TestACreateIsCutShortByItsAccountAlone(t *testing.T) {
	_, svc, created := cutMidClone(t)
	other := svc.ForAccount("acct_b", nil)
	other.Ending(creatingID)()
	if _, err := other.Stop(t.Context(), creatingID); err == nil || problem.From(err).Code != domain.ErrNotFound.Code {
		t.Fatalf("stop = %v, want %s", err, domain.ErrNotFound.Code)
	}
	select {
	case err := <-created:
		t.Fatalf("the create ended: %v", err)
	default:
	}
	if _, err := svc.Close(t.Context(), creatingID, app.CloseInput{}); err != nil {
		t.Fatal(err)
	}
}

// A create sent again after the stop makes nothing, on this runner or the next,
// and the stop is reported again: the control plane sends one at a hello, before
// it reads the stop that is still on its way. Regresses if the record says only
// that the create is unfinished, which starts the agent somebody stopped.
func TestACreateSentAgainAfterAStopStartsNothing(t *testing.T) {
	h, svc, created := cutMidClone(t)
	if _, err := svc.Stop(t.Context(), creatingID); err != nil {
		t.Fatal(err)
	}
	<-created

	next := h.boot(t, h.worktrees)
	if _, err := next.Create(t.Context(), taskInput()); !errors.Is(err, app.ErrCutShort) {
		t.Fatalf("the create sent again answered %v, want ErrCutShort", err)
	}
	if up, _ := h.terminals.List(t.Context()); len(up) != 0 {
		t.Fatalf("started: %v", up)
	}
	if !slices.Equal(h.events.states, []domain.State{domain.StateStopped}) {
		t.Fatalf("published %q, want [stopped]", h.events.states)
	}
	if _, err := next.Restart(t.Context(), creatingID); err != nil || !strings.Contains(h.launched(t), firstTask) {
		t.Fatalf("restart: %v", err)
	}
}

// madeTwo is a session over two repositories whose create an earlier runner did
// not finish, with both worktrees made, on a runner started since.
func madeTwo(t *testing.T, git func(*fake.Worktrees) app.Worktrees) (*host, *app.Service, []domain.Checkout) {
	t.Helper()
	h := newHost(t)
	first := h.boot(t, h.worktrees)
	in := taskInput()
	in.More = []app.CheckoutInput{{Repo: "acme-labs/docs", BaseBranch: "main"}}
	done := first.Ending(creatingID)
	if _, err := first.Create(t.Context(), in); !errors.Is(err, app.ErrCutShort) {
		t.Fatalf("the create answered %v, want ErrCutShort", err)
	}
	done()
	left, err := first.Stop(t.Context(), creatingID)
	if err != nil {
		t.Fatal(err)
	}
	for _, checkout := range left.Checkouts() {
		h.worktrees.Paths[checkout.Worktree] = left.Branch
	}
	return h, h.boot(t, git(h.worktrees)), left.Checkouts()
}

func plain(git *fake.Worktrees) app.Worktrees { return git }

// A close removes what a create cut short had made, whichever runner cut it.
// Regresses if that is remembered in the process alone: a session stopped, then
// deleted after the runner updated itself, left its checkout for good.
func TestACloseRemovesWhatACutCreateMade(t *testing.T) {
	h, svc, checkouts := madeTwo(t, plain)

	closed, err := svc.Close(t.Context(), creatingID, app.CloseInput{Push: true})
	if err != nil || closed.State != domain.StateClosed {
		t.Fatalf("closed = %s, err = %v", closed.State, err)
	}
	for _, checkout := range checkouts {
		if h.worktrees.Exists(checkout.Worktree) {
			t.Fatalf("%s was kept", checkout.Worktree)
		}
	}
}

// One with work in it refuses the close, as any session does, and says so: the
// other checkouts go, Restart still finishes the session, and a close that
// accepts the loss removes it. Regresses if the refusal is swallowed: the
// session is closed and nobody is told of the work left on the host.
func TestACloseOfACutCreateWithWorkInItIsRefused(t *testing.T) {
	h, svc, checkouts := madeTwo(t, plain)
	h.worktrees.DirtyPaths[checkouts[0].Worktree] = true

	_, err := svc.Close(t.Context(), creatingID, app.CloseInput{Push: true})
	if err == nil || problem.From(err).Code != domain.ErrPushRejected.Code {
		t.Fatalf("close = %v, want %s", err, domain.ErrPushRejected.Code)
	}
	if !h.worktrees.Exists(checkouts[0].Worktree) || h.worktrees.Exists(checkouts[1].Worktree) {
		t.Fatalf("worktrees left: %v, want the changed one", h.worktrees.Paths)
	}
	if !slices.Equal(h.events.states, []domain.State{domain.StateStopped}) {
		t.Fatalf("published %q, want [stopped]", h.events.states)
	}

	if _, err := svc.Close(t.Context(), creatingID, app.CloseInput{Push: true, Force: true}); err != nil {
		t.Fatal(err)
	}
	if h.worktrees.Exists(checkouts[0].Worktree) {
		t.Fatal("the close that accepts the loss kept the worktree")
	}
}

// committedWorktrees is git whose worktrees each hold a commit nobody pushed, on
// the session's branch or elsewhere.
type committedWorktrees struct {
	*fake.Worktrees
	elsewhere bool
}

func (g committedWorktrees) RemoveUnfinished(ctx context.Context, repo domain.Repository, path, branch, from string) error {
	if g.elsewhere || from != "refs/heads/"+branch {
		return domain.ErrHasWork
	}
	return g.Remove(ctx, repo, path, false)
}

// A push of the session's branch does not save a commit made off it, so that
// one refuses the close. Regresses if the worktree goes once the push is
// through: nothing on the host names a commit made on no branch.
func TestACloseOfACutCreateKeepsACommitOffItsBranch(t *testing.T) {
	h, svc, checkouts := madeTwo(t, func(git *fake.Worktrees) app.Worktrees { return committedWorktrees{git, true} })

	_, err := svc.Close(t.Context(), creatingID, app.CloseInput{Push: true})
	if err == nil || problem.From(err).Code != domain.ErrPushRejected.Code {
		t.Fatalf("close = %v, want %s", err, domain.ErrPushRejected.Code)
	}
	if len(h.worktrees.Paths) != len(checkouts) {
		t.Fatalf("worktrees left: %v", h.worktrees.Paths)
	}
}

// Commits somebody made there are pushed, and then nothing keeps the worktrees.
func TestACloseOfACutCreatePushesItsCommits(t *testing.T) {
	h, svc, checkouts := madeTwo(t, func(git *fake.Worktrees) app.Worktrees { return committedWorktrees{git, false} })

	if _, err := svc.Close(t.Context(), creatingID, app.CloseInput{}); err == nil {
		t.Fatal("a close that pushes nothing threw the commits away")
	}
	if _, err := svc.Close(t.Context(), creatingID, app.CloseInput{Push: true}); err != nil {
		t.Fatal(err)
	}
	if len(h.worktrees.Pushed) != len(checkouts) || len(h.worktrees.Paths) != 0 {
		t.Fatalf("pushed %v and kept %v", h.worktrees.Pushed, h.worktrees.Paths)
	}
}

// abandonedWorktrees is git stopped in the middle of a removal.
type abandonedWorktrees struct{ *fake.Worktrees }

func (abandonedWorktrees) RemoveUnfinished(context.Context, domain.Repository, string, string, string) error {
	return domain.ErrGitAbandoned
}

// A removal that did not finish is no close: answered closed, the control plane
// would never ask again.
func TestACloseThatCouldNotRemoveIsNotAnsweredClosed(t *testing.T) {
	h, svc, _ := madeTwo(t, func(git *fake.Worktrees) app.Worktrees { return abandonedWorktrees{git} })

	if _, err := svc.Close(t.Context(), creatingID, app.CloseInput{Push: true}); err == nil {
		t.Fatal("closed with the worktrees still there")
	}
	if slices.Contains(h.events.states, domain.StateClosed) {
		t.Fatalf("published %q", h.events.states)
	}
}
