package app_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// Agents run agents: a session's agent starts helpers as sessions of its
// own, sends them work and hears back from them, through the runner on its
// host.

type family struct {
	svc       *app.Service
	children  *app.Children
	terminals *fake.Terminals
	worktrees *fake.Worktrees
	reports   *heldReports
	parent    domain.Session
}

func newFamily(t *testing.T) family {
	t.Helper()
	return newFamilyOver(t, func(terminals *fake.Terminals) app.Terminals { return terminals })
}

// newFamilyOver is newFamily whose service reaches the terminals through over.
func newFamilyOver(t *testing.T, over func(*fake.Terminals) app.Terminals) family {
	t.Helper()
	terminals, places, worktrees := fake.NewTerminals(), fake.NewPlaces(), fake.NewWorktrees()
	reports := &heldReports{reports: map[string]domain.ProgramReport{}}
	svc, err := app.New(app.Options{
		Terminals: over(terminals), Worktrees: worktrees, Classifier: manifest.New(manifest.Options{}),
		Places: places, Layout: domain.Layout{Root: "/home/jordi/oppenheimer"}, ProgramStatus: reports,
	})
	if err != nil {
		t.Fatal(err)
	}
	parent, err := svc.Create(context.Background(), app.CreateInput{Repo: "jordi/oppenheimer", BaseBranch: "main", Agent: domain.AgentClaude})
	if err != nil {
		t.Fatal(err)
	}
	// The parent's checkout is a folder on the host, which a child may run in.
	places.Folders[parent.Cwd()] = true
	reports.say(parent.ID, "state=idle")
	children := app.NewChildren(app.ChildrenOptions{Sessions: svc, Terminals: terminals, ProgramStatus: reports})
	return family{svc: svc, children: children, terminals: terminals, worktrees: worktrees, reports: reports, parent: parent}
}

func (f family) child(t *testing.T, in app.DelegateInput) domain.Session {
	t.Helper()
	in.Parent = f.parent.ID
	if in.Task == "" {
		in.Task = "review src/x.go, read-only"
	}
	child, err := f.children.Delegate(context.Background(), in)
	if err != nil {
		t.Fatal(err)
	}
	return child
}

func (f family) state(t *testing.T, id string) domain.State {
	t.Helper()
	s, err := f.svc.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	return s.State
}

// parentHead is the commit the tests' parent has checked out: work it
// committed and never pushed.
const parentHead = "0123456789abcdef0123456789abcdef01234567"

// A child gets a worktree of its own of its parent's repository, on a branch
// of its own cut from the commit its parent's HEAD is at, with its task as its
// first message, and is recorded as the parent's. Running it in the parent's
// folder had two agents writing one tree, and cutting it from the base left
// it without the parent's commits.
func TestADelegatedChildGetsItsOwnWorktreeAtItsParentsHead(t *testing.T) {
	f := newFamily(t)
	f.worktrees.SetHead(f.parent.Worktree, parentHead)

	child := f.child(t, app.DelegateInput{Agent: domain.AgentCodex})

	if child.Parent != f.parent.ID || child.Place != domain.PlaceWorktree || child.Repo != f.parent.Repo ||
		child.BaseBranch != f.parent.BaseBranch || child.Worktree == f.parent.Worktree || child.Branch == f.parent.Branch {
		t.Fatalf("child %+v", child)
	}
	if from := f.worktrees.CutFromOf(child.Worktree); from != parentHead {
		t.Fatalf("the child was cut from %q, not its parent's HEAD", from)
	}
	launched := f.terminals.Launches[child.Target(0)]
	if launched.Dir != child.Worktree || !strings.Contains(launched.Command, "review src/x.go") {
		t.Fatalf("launched %+v", launched)
	}
	if children := f.children.Of(f.parent.ID); len(children) != 1 || children[0].ID != child.ID {
		t.Fatalf("children %v", children)
	}
}

// A child made here alone keeps the GitHub id of its parent's checkout, which
// is how the store is found once the repository has been renamed: without
// it the child looked for a store under the new name and found none.
func TestAChildMadeHereKeepsItsParentsRepositoryID(t *testing.T) {
	f := newFamily(t)
	parent, err := f.svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", BaseBranch: "main", GithubRepoID: 42, Agent: domain.AgentClaude,
	})
	if err != nil {
		t.Fatal(err)
	}
	f.reports.say(parent.ID, "state=idle")
	f.parent = parent

	child := f.child(t, app.DelegateInput{})

	if child.GithubRepoID != 42 || child.Place != domain.PlaceWorktree {
		t.Fatalf("child %+v", child)
	}
}

// A base branch named for the child cuts it from that branch on origin, not
// from the parent's HEAD.
func TestAChildGivenABaseIsCutFromIt(t *testing.T) {
	f := newFamily(t)
	f.worktrees.SetHead(f.parent.Worktree, parentHead)

	child := f.child(t, app.DelegateInput{BaseBranch: "release"})

	if child.Place != domain.PlaceWorktree || child.BaseBranch != "release" || f.worktrees.CutFromOf(child.Worktree) != "" {
		t.Fatalf("child %+v, cut from %q", child, f.worktrees.CutFromOf(child.Worktree))
	}
}

// Here runs the child beside its parent, in the parent's own checkout, as a
// folder session the runner never writes to or removes.
func TestAChildAskedToRunHereSharesItsParentsFolder(t *testing.T) {
	f := newFamily(t)

	child := f.child(t, app.DelegateInput{Here: true})

	if child.Place != domain.PlaceFolder || child.Folder != f.parent.Cwd() {
		t.Fatalf("child %+v", child)
	}
	if launched := f.terminals.Launches[child.Target(0)]; launched.Dir != f.parent.Cwd() {
		t.Fatalf("launched %+v", launched)
	}
	_, err := f.children.Delegate(context.Background(), app.DelegateInput{
		Parent: f.parent.ID, Task: "x", Here: true, BaseBranch: "main",
	})
	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != domain.ErrInvalidInput.Code {
		t.Fatalf("here with a base: %v", err)
	}
}

// A parent whose HEAD cannot be read leaves nothing to cut from; the child is
// refused with the way out rather than quietly cut from the base, which would
// drop the parent's work from under it.
func TestAChildOfAParentWithNoReadableHeadIsRefused(t *testing.T) {
	f := newFamily(t)
	f.worktrees.Heads = map[string]string{}

	_, err := f.children.Delegate(context.Background(), app.DelegateInput{Parent: f.parent.ID, Task: "x"})

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != domain.ErrInvalidInput.Code || !strings.Contains(err.Error(), "here") {
		t.Fatalf("err %v", err)
	}
	if children := f.children.Of(f.parent.ID); len(children) != 0 {
		t.Fatalf("children %v", children)
	}
}

// A message is pasted and then submitted: an agent that reads an Enter
// arriving with the paste as part of it would never send it. Claude Code's
// prompt is emptied first, which holds the message it was stopped on.
func TestTellPastesThenSubmits(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFamily(t)
		before := f.terminals.Screens[f.parent.Target(0)]
		go func() {
			// The agent picks the message up.
			time.Sleep(300 * time.Millisecond)
			f.reports.say(f.parent.ID, "state=working")
		}()
		told, err := f.children.Tell(context.Background(), f.parent.ID, "focus on the error path")
		if err != nil {
			t.Fatal(err)
		}
		if !slices.Contains(f.terminals.PastesSoFar(), "focus on the error path") {
			t.Fatalf("pastes %q", f.terminals.PastesSoFar())
		}
		if got := strings.TrimPrefix(f.terminals.Screens[f.parent.Target(0)], before); got != strings.Repeat("\x15", 32)+"focus on the error path\r" {
			t.Fatalf("typed %q", got)
		}
		if told.Started == nil || !*told.Started {
			t.Fatalf("started %v", told.Started)
		}
	})
}

// The parent hears when its child needs attention, in its own input, marked
// as the child's.
func TestAParentHearsWhenItsChildIsBlocked(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFamily(t)
		child := f.child(t, app.DelegateInput{})
		f.reports.say(child.ID, "state=blocked:kind=permission:msg=YXBwcm92ZSBCYXNo")
		if _, err := f.svc.Refresh(context.Background(), child.ID); err != nil {
			t.Fatal(err)
		}
		want := `<oppenheimer from="` + child.ID + `" state="blocked">permission: approve Bash</oppenheimer>`
		aWhile()
		if !slices.Contains(f.terminals.PastesSoFar(), want) {
			t.Fatalf("the parent was typed %q, want %q", f.terminals.PastesSoFar(), want)
		}

		quiet := f.child(t, app.DelegateInput{Quiet: true})
		f.reports.say(quiet.ID, "state=blocked:kind=question")
		_, _ = f.svc.Refresh(context.Background(), quiet.ID)
		aWhile()
		for _, paste := range f.terminals.PastesSoFar() {
			if strings.Contains(paste, quiet.ID) {
				t.Fatalf("a quiet child sent a note: %q", paste)
			}
		}
	})
}

// A child's own report reaches the parent marked as the child's.
func TestAChildReportsToItsParent(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFamily(t)
		child := f.child(t, app.DelegateInput{})
		go func() {
			time.Sleep(200 * time.Millisecond)
			f.reports.say(f.parent.ID, "state=working")
		}()
		if _, err := f.children.Report(context.Background(), child.ID, "two bugs, both in parse()"); err != nil {
			t.Fatal(err)
		}
		want := `<oppenheimer from="` + child.ID + `">two bugs, both in parse()</oppenheimer>`
		if !slices.Contains(f.terminals.PastesSoFar(), want) {
			t.Fatalf("pastes %q", f.terminals.PastesSoFar())
		}
		if _, err := f.children.Report(context.Background(), f.parent.ID, "x"); err == nil {
			t.Fatal("a session with no parent reported to one")
		}
	})
}

// Children end with their parent, unless they were asked to outlive it.
func TestChildrenEndWithTheirParent(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFamily(t)
		child := f.child(t, app.DelegateInput{})
		keeper := f.child(t, app.DelegateInput{OutliveParent: true})
		if _, err := f.svc.Stop(context.Background(), f.parent.ID); err != nil {
			t.Fatal(err)
		}
		synctest.Wait()
		if got := f.state(t, child.ID); got != domain.StateStopped {
			t.Fatalf("a child is %s once its parent has ended, want stopped", got)
		}
		if got := f.state(t, keeper.ID); !got.Live() {
			t.Fatalf("a child asked to outlive its parent is %s", got)
		}
	})
}

// stuckTerminals never finishes ending a tmux session it did not see end by
// itself, until release closes: a tmux that stopped answering.
type stuckTerminals struct {
	*fake.Terminals
	release chan struct{}
}

func (s stuckTerminals) Kill(ctx context.Context, name string) error {
	select {
	case <-s.release:
		return s.Terminals.Kill(ctx, name)
	case <-ctx.Done():
		return ctx.Err()
	}
}

// A parent that ends with children that will not stop holds nobody else up:
// the pass that noticed goes on to every other session, and each child is
// ended without waiting for the one before it.
func TestAStuckChildDoesNotHoldTheOtherSessions(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		release := make(chan struct{})
		f := newFamilyOver(t, func(terminals *fake.Terminals) app.Terminals {
			return stuckTerminals{Terminals: terminals, release: release}
		})
		ctx := context.Background()
		first, second := f.child(t, app.DelegateInput{Quiet: true}), f.child(t, app.DelegateInput{Quiet: true})
		other, err := f.svc.Create(ctx, app.CreateInput{Repo: "jordi/oppenheimer", BaseBranch: "main", Agent: domain.AgentClaude})
		if err != nil {
			t.Fatal(err)
		}
		f.reports.say(other.ID, "state=working")
		_ = f.terminals.Kill(ctx, f.parent.TmuxName())

		passed := make(chan error, 1)
		go func() {
			_, err := f.svc.RefreshAll(ctx)
			passed <- err
		}()
		synctest.Wait()
		select {
		case err := <-passed:
			if err != nil {
				t.Fatal(err)
			}
		default:
			t.Error("the pass over every session is waiting for a child to stop")
		}
		if got := f.state(t, other.ID); got != domain.StateWorking {
			t.Errorf("the other session reads %s, want working", got)
		}
		// A process about to exit waits for them instead.
		close(release)
		f.children.Settle()
		for _, child := range []domain.Session{first, second} {
			if got := f.state(t, child.ID); got != domain.StateStopped {
				t.Errorf("a child is %s once its parent's end settled", got)
			}
		}
	})
}

// Waiting returns once a child that started work has finished it; a child
// that has not started yet is not finished.
func TestWaitReturnsOnceTheChildFinished(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFamily(t)
		child := f.child(t, app.DelegateInput{})
		f.reports.say(child.ID, "state=idle")

		short, cancel := context.WithTimeout(context.Background(), 600*time.Millisecond)
		_, err := f.children.Wait(short, f.parent.ID, nil)
		cancel()
		if err == nil {
			t.Fatal("a child that has not started counted as finished")
		}

		f.reports.say(child.ID, "state=working")
		_, _ = f.svc.Refresh(context.Background(), child.ID)
		go func() {
			time.Sleep(300 * time.Millisecond)
			f.reports.say(child.ID, "state=done:msg=ZG9uZQ==")
		}()
		got, err := f.children.Wait(context.Background(), f.parent.ID, nil)
		if err != nil {
			t.Fatal(err)
		}
		if len(got) != 1 || got[0].State != domain.StateDone {
			t.Fatalf("waited for %+v", got)
		}
		aWhile() // the parent is told as well, by a note of its own
	})
}

// A child whose whole turn fell between two refreshes has still finished
// it: its own report counted the turn, which no refresh had to see.
func TestWaitCountsATurnNoRefreshSaw(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFamily(t)
		child := f.child(t, app.DelegateInput{})
		f.reports.say(child.ID, "state=working")
		f.reports.say(child.ID, "state=idle")
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		got, err := f.children.Wait(ctx, f.parent.ID, []string{child.ID})
		if err != nil || len(got) != 1 || got[0].State != domain.StateIdle {
			t.Fatalf("waited for %+v: %v", got, err)
		}
	})
}

// aWhile is longer than a note to a parent is tried for. It is for tests in a
// synctest bubble, whose clock it moves.
func aWhile() {
	time.Sleep(time.Hour)
	synctest.Wait()
}

// A child exists to take a task. ZCode takes none on its command line, so a
// child on it would start idle with the task lost: the delegate refuses it
// rather than start one.
func TestAChildIsRefusedAnAgentThatTakesNoTask(t *testing.T) {
	f := newFamily(t)
	_, err := f.children.Delegate(context.Background(), app.DelegateInput{
		Parent: f.parent.ID, Agent: domain.AgentZCode, Task: "review src/x.go, read-only",
	})
	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != domain.ErrInvalidInput.Code {
		t.Fatalf("delegating to zcode = %v, want %s", err, domain.ErrInvalidInput.Code)
	}
}

// A message typed into ZCode empties its prompt first: ZCode recalls its last
// prompt on an Up arrow (an approval dialog's, a wheel over the terminal), so
// a report pasted after that text would be sent joined to it.
// Regression: a child's report reaching a ZCode parent as "<its last
// prompt><the report>".
func TestTellEmptiesZCodesPromptBeforeTyping(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFamily(t)
		z, err := f.svc.Create(context.Background(), app.CreateInput{Repo: "jordi/oppenheimer", BaseBranch: "main", Agent: domain.AgentZCode})
		if err != nil {
			t.Fatal(err)
		}
		f.reports.say(z.ID, "state=idle")
		before := f.terminals.Screens[z.Target(0)]
		go func() {
			time.Sleep(300 * time.Millisecond)
			f.reports.say(z.ID, "state=working")
		}()
		if _, err := f.children.Tell(context.Background(), z.ID, "the tests pass"); err != nil {
			t.Fatal(err)
		}
		if got := strings.TrimPrefix(f.terminals.Screens[z.Target(0)], before); got != "\x15the tests pass\r" {
			t.Fatalf("typed %q, want Ctrl+U, the message, then Enter", got)
		}
		// An agent with nothing to clear gets the message alone.
		plain, err := f.svc.Create(context.Background(), app.CreateInput{Repo: "jordi/oppenheimer", BaseBranch: "main", Agent: domain.AgentCodex})
		if err != nil {
			t.Fatal(err)
		}
		f.reports.say(plain.ID, "state=idle")
		plainBefore := f.terminals.Screens[plain.Target(0)]
		go func() {
			time.Sleep(300 * time.Millisecond)
			f.reports.say(plain.ID, "state=working")
		}()
		if _, err := f.children.Tell(context.Background(), plain.ID, "hello"); err != nil {
			t.Fatal(err)
		}
		if got := strings.TrimPrefix(f.terminals.Screens[plain.Target(0)], plainBefore); got != "hello\r" {
			t.Fatalf("typed %q into Codex, want the message and Enter", got)
		}
	})
}

// spawner stands in for the control plane: it records what it was asked and
// answers with what a test chose. make, set, plays the `session.create` that
// follows a spawn the control plane took.
type spawner struct {
	asked []app.SpawnAsk
	id    string
	err   error
	make  func(app.SpawnAsk)
}

func (s *spawner) Spawn(_ context.Context, ask app.SpawnAsk) (string, error) {
	s.asked = append(s.asked, ask)
	if s.err != nil {
		return "", s.err
	}
	if s.make != nil {
		go s.make(ask)
	}
	return s.id, nil
}

// newListedFamily is newFamily with a parent the control plane made, under
// the UUID it named it by.
func newListedFamily(t *testing.T) family {
	t.Helper()
	f := newFamily(t)
	parent, err := f.svc.Create(context.Background(), app.CreateInput{
		ID: "0c9b5f1e-6a2d-4b7c-9e3f-1a2b3c4d5e6f", Folder: f.parent.Cwd(), Agent: domain.AgentClaude,
	})
	if err != nil {
		t.Fatal(err)
	}
	f.reports.say(parent.ID, "state=idle")
	f.parent = parent
	return f
}

// A child of a session the control plane made is asked of the control plane,
// so the console lists it under its parent, and is the session whose create
// follows; it is not made a second time here.
func TestAChildOfAListedSessionIsAskedOfTheControlPlane(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newListedFamily(t)
		childID := "7d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6"
		cp := &spawner{id: childID}
		cp.make = func(ask app.SpawnAsk) {
			time.Sleep(10 * time.Millisecond)
			_, _ = f.svc.Create(context.Background(), app.CreateInput{
				ID: childID, Folder: ask.Folder, Agent: domain.AgentCodex, Parent: ask.Parent, Quiet: ask.Quiet,
				Launch: domain.Launch{Prompt: ask.Task},
			})
		}
		f.children.SetSpawner(cp)

		child := f.child(t, app.DelegateInput{Agent: domain.AgentCodex, Quiet: true})

		if child.ID != childID || child.Parent != f.parent.ID {
			t.Fatalf("child %+v", child)
		}
		if len(cp.asked) != 1 {
			t.Fatalf("asked %d times", len(cp.asked))
		}
		ask := cp.asked[0]
		if ask.Parent != f.parent.ID || ask.Agent != "codex" || ask.Folder != f.parent.Cwd() || !ask.Quiet {
			t.Fatalf("ask %+v", ask)
		}
		if children := f.children.Of(f.parent.ID); len(children) != 1 {
			t.Fatalf("children %v", children)
		}
	})
}

// A listed parent in a worktree asks for the child's own worktree of the
// parent's repository, by the control plane's id for it, cut from the
// parent's HEAD; the create that follows carries the commit back.
func TestAChildOfAListedWorktreeSessionAsksForItsParentsHead(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFamily(t)
		parent, err := f.svc.Create(context.Background(), app.CreateInput{
			ID: "0c9b5f1e-6a2d-4b7c-9e3f-1a2b3c4d5e6f", Repo: "jordi/oppenheimer", BaseBranch: "develop",
			GithubRepoID: 42, CheckoutID: "5a6b7c8d-1e2f-4a3b-8c4d-5e6f7a8b9c0d", Agent: domain.AgentClaude,
		})
		if err != nil {
			t.Fatal(err)
		}
		f.reports.say(parent.ID, "state=idle")
		f.parent = parent
		f.worktrees.SetHead(parent.Worktree, parentHead)
		childID := "7d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6"
		cp := &spawner{id: childID}
		cp.make = func(ask app.SpawnAsk) {
			_, _ = f.svc.Create(context.Background(), app.CreateInput{
				ID: childID, Repo: "jordi/oppenheimer", BaseBranch: ask.BaseBranch, StartCommit: ask.StartCommit,
				GithubRepoID: ask.GithubRepoID, Agent: domain.AgentClaude, Parent: ask.Parent,
				Launch: domain.Launch{Prompt: ask.Task},
			})
		}
		f.children.SetSpawner(cp)

		child := f.child(t, app.DelegateInput{})

		synctest.Wait() // the child is answered as soon as it is known, its checkout still being cut
		ask := cp.asked[0]
		if ask.Folder != "" || ask.GithubRepoID != 42 || ask.BaseBranch != "develop" || ask.StartCommit != parentHead {
			t.Fatalf("ask %+v", ask)
		}
		if child.ID != childID || f.worktrees.CutFromOf(child.Worktree) != parentHead {
			t.Fatalf("child %+v, cut from %q", child, f.worktrees.CutFromOf(child.Worktree))
		}
	})
}

// A control plane that cannot take the ask (no link, a parent it does not
// hold) leaves the child to be made here, as before there was one to ask.
func TestAChildIsMadeHereWhenTheControlPlaneDoesNotTakeIt(t *testing.T) {
	f := newListedFamily(t)
	f.children.SetSpawner(&spawner{err: app.ErrSpawnUnanswered})

	child := f.child(t, app.DelegateInput{})

	if child.Parent != f.parent.ID || domain.KnownToControlPlane(child.ID) {
		t.Fatalf("child %+v", child)
	}
}

// A refusal (too deep, too many) is the agent's to read, and no child is made.
func TestARefusedChildIsMadeNowhere(t *testing.T) {
	f := newListedFamily(t)
	f.children.SetSpawner(&spawner{err: domain.ErrChildRefused.WithDetail("SESSIONS_066: too many")})

	_, err := f.children.Delegate(context.Background(), app.DelegateInput{Parent: f.parent.ID, Task: "x"})

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != domain.ErrChildRefused.Code || !strings.Contains(err.Error(), "SESSIONS_066") {
		t.Fatalf("err %v", err)
	}
	if children := f.children.Of(f.parent.ID); len(children) != 0 {
		t.Fatalf("children %v", children)
	}
}

// A task the control plane would drop unread for its size is refused here,
// before the ask, so the agent is told why instead of waiting out a timeout.
func TestAChildTaskOverTheControlPlanesBoundIsRefusedBeforeTheAsk(t *testing.T) {
	f := newListedFamily(t)
	cp := &spawner{}
	f.children.SetSpawner(cp)

	_, err := f.children.Delegate(context.Background(), app.DelegateInput{
		Parent: f.parent.ID, Task: strings.Repeat("é", domain.FirstPromptMaxBytes/2+1),
	})

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != domain.ErrInvalidInput.Code {
		t.Fatalf("err %v", err)
	}
	if len(cp.asked) != 0 || len(f.children.Of(f.parent.ID)) != 0 {
		t.Fatalf("asked %d, children %v", len(cp.asked), f.children.Of(f.parent.ID))
	}
}
