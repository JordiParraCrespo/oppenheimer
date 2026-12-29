package app

import (
	"context"
	"errors"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Opening a session: what a create takes, the stages it walks, the files of
// its first task, and how a create redelivered for the same id joins the one
// already running. What differs by where the session runs is places.go's.

// CreateInput is what opening a session takes, from the link or the CLI.
type CreateInput struct {
	// ID is the control plane's session id when the create arrives over the
	// link, so an attach that names it finds it; the CLI leaves it empty and
	// one is minted.
	ID string
	// Folder, set, makes a folder session: the agent starts in this
	// folder, which must already be a directory on the host, and nothing is
	// cloned, cut or written. Repo, Remote, the branches, the checkout and
	// Tenant are then left empty.
	Folder string
	// Tenant is the account and workspace whose work folder levels the
	// session's folder and its store sit under; zero is domain.LocalTenant,
	// what a session the CLI makes uses.
	Tenant domain.Tenant
	// Owner is the account the session belongs to (domain.Session.Owner):
	// the identity whose link asked for it, the parent's for a child, the
	// one `--account` names for the host's own CLI.
	Owner string
	// GitAuthor is who the session's commits are by (domain.Session.GitAuthor):
	// its creator, as the control plane names them; a child's parent's.
	GitAuthor domain.GitAuthor
	// WorkspaceSlug is the workspace's slug, recorded in its folder's marker
	// for a person reading the work folder; the folder is named by the id.
	WorkspaceSlug string
	// Slug names the session's folder, `sessions/<slug>`; empty derives one
	// from the branch and the id.
	Slug string
	// Directory names the checkout inside the session's folder; empty is the
	// repository's own name.
	Directory string
	Repo      string
	// Remote is where the store is fetched from. The control plane supplies
	// it with a credential-helper-backed URL; nothing is written to disk.
	Remote string
	// BaseBranch is what the session's branch is cut from.
	BaseBranch string
	// StartCommit, when set, is the commit the session's new branch is cut
	// from instead of BaseBranch's tip: a child's own worktree starts where
	// its parent's HEAD is. BaseBranch stays what its changes are read
	// against.
	StartCommit string
	// Branch, when empty, means a new branch named after the session.
	Branch string
	// Existing checks out Branch instead of creating it.
	Existing bool
	Name     string
	Agent    domain.Agent
	// Launch is the model, permission, effort and first task, as argv, from
	// the catalog. Zero for a CLI-created session.
	Launch domain.Launch
	// CheckoutID and GithubRepoID are the control plane's names for the
	// repository, kept for the credential helper.
	CheckoutID   string
	GithubRepoID int64
	// More are the checkouts past the first, for a session over several
	// repositories (one worktree each, side by side in the session's folder,
	// all on Branch). The first is the fields above, so a create of one
	// repository reads as it always did.
	More []CheckoutInput
	// Files are the files attached to the first task, already pulled.
	// Each is saved outside the worktree before anything is made, and its
	// path appended to the prompt the agent is launched with.
	Files []CreateFile
	// Parent, OutliveParent and Quiet make the session a child of another
	// session's agent (Delegate).
	Parent        string
	OutliveParent bool
	Quiet         bool
	// Keep brings the session back on its own after a reboot.
	Keep bool
	// Progress, when set, hears each stage start and land, in order, with the
	// session as it stands at each. StageTerminal landing is what says the
	// session has a pane to attach to. It must not block.
	Progress func(domain.StageEvent)
}

// CheckoutInput is one repository a session checks out past its first: the
// same fields CreateInput carries for the first.
type CheckoutInput struct {
	// Directory names the checkout inside the session's folder; empty is the
	// repository's own name.
	Directory    string
	Repo         string
	Remote       string
	BaseBranch   string
	StartCommit  string
	CheckoutID   string
	GithubRepoID int64
}

// checkouts is every checkout the create asks for, the first first.
func (in CreateInput) checkouts() []CheckoutInput {
	first := CheckoutInput{
		Directory: in.Directory, Repo: in.Repo, Remote: in.Remote, BaseBranch: in.BaseBranch,
		StartCommit: in.StartCommit, CheckoutID: in.CheckoutID, GithubRepoID: in.GithubRepoID,
	}
	return append([]CheckoutInput{first}, in.More...)
}

// CreateFile is one file attached to a session's first task.
type CreateFile struct {
	// ID names the file on disk, so it is a plain name: the control plane's
	// file id, checked at the link.
	ID        string
	MediaType string
	Data      []byte
}

// Create makes a session. A worktree session gets its folder, its store, its
// worktree, a tmux session and the agent in window 0; a folder session only
// the tmux session and the agent, in a folder that is already there. Each
// step is observable on disk, so a failure half-way leaves something a person
// can look at rather than a mystery.
func (s *Service) Create(ctx context.Context, in CreateInput) (domain.Session, error) {
	// Whatever effort arrives now is a level of the CLI's own; say so on the
	// launch that is saved, so a restart can tell it from an older stop.
	in.Launch.EffortIsLevel = true
	if err := s.terminals.Available(ctx); err != nil {
		return domain.Session{}, err
	}
	agent := in.Agent
	if agent == "" {
		agent = domain.AgentClaude
	}
	if !agent.Valid() {
		return domain.Session{}, domain.ErrInvalidInput.WithDetail("%v: %q", domain.ErrUnknownAgent, agent)
	}
	if err := s.checkFiles(in.Files, in.Launch.Prompt); err != nil {
		return domain.Session{}, err
	}
	id := in.ID
	if id == "" {
		minted, err := domain.NewID()
		if err != nil {
			return domain.Session{}, domain.ErrInvalidInput.WithDetail("generate a session id: %v", err).WithCause(err)
		}
		id = minted
	}

	session, err := s.sessionFor(id, in)
	if err != nil {
		return domain.Session{}, err
	}
	now := s.now().UTC()
	session.ID, session.Agent, session.Launch = id, agent, in.Launch
	session.Parent, session.OutliveParent, session.Quiet = in.Parent, in.OutliveParent, in.Quiet
	session.Keep, session.Owner, session.GitAuthor = in.Keep, in.Owner, in.GitAuthor
	if s.readers != nil && in.Owner != "" {
		_, session.OwnHomes = s.readers(in.Owner)
	}
	session.State, session.Created, session.Updated = domain.StateCreating, now, now
	session.Windows = []domain.Window{{Index: 0, Name: string(agent), Agent: true}}
	session.Unfinished = in.unfinished()
	// Idempotent by session id: a create redelivered after a reconnect joins
	// the create still making the session, or finds the session it made.
	if running, owner := s.creationOf(id); running != nil {
		if owner != session.Owner {
			return domain.Session{}, domain.ErrNotFound.WithDetail("no session %q on this host", id)
		}
		return running.wait(ctx)
	}
	release, err := s.takeTurn(ctx, id)
	if err != nil {
		return domain.Session{}, err
	}
	defer release()
	if left, ok := s.leftUnfinished(id); ok && left.Unfinished.Stopped && left.Owner == session.Owner {
		// Sent before the control plane heard of the stop, which it hears again.
		left.State = domain.StateStopped
		s.announce(left)
		return domain.Session{}, stoppedWhileCreated(id)
	}
	work, cut := context.WithCancelCause(ctx)
	defer cut(nil)
	c, existing := s.begin(session, cut)
	if existing != nil {
		return *existing, nil
	}
	if c == nil {
		return domain.Session{}, domain.ErrNotFound.WithDetail("no session %q on this host", id)
	}
	return s.settle(c, func() (domain.Session, error) {
		// The files go to disk, then the record that names them, then the work: a
		// runner that dies anywhere past here leaves a create that can be
		// finished (finish), its first task included.
		files, err := s.saveFiles(id, in.Files)
		if err != nil {
			return domain.Session{}, err
		}
		session.Unfinished.Files = files
		if len(in.Files) == 0 && c.left != nil {
			session.Unfinished.Files = c.left.Unfinished.Files
		}
		s.leave(session)
		created, err := s.create(domain.WithSession(work, id), in, session)
		// A create that was cancelled (the runner stopping, or a command that
		// came to end the session) did not fail: it stays there to be finished.
		// One that failed is answered as failed, and a retry sends it whole again.
		if err != nil && work.Err() == nil {
			s.forget(id)
		}
		return created, cutShort(work, id, err)
	})
}

// ErrCutShort is a create that did not fail but was stopped, by a command that
// came to end its session (Ending).
var ErrCutShort = errors.New("the session was stopped or closed while it was being created")

// errCut is what such a create's context is cancelled with.
var errCut = errors.New("cut short")

// cutShort is a create's err, said as ErrCutShort when that is why it stopped.
func cutShort(work context.Context, id string, err error) error {
	if err == nil || !errors.Is(context.Cause(work), errCut) {
		return err
	}
	return stoppedWhileCreated(id)
}

func stoppedWhileCreated(id string) error {
	return domain.ErrNotRunning.WithDetail("session %s was stopped or closed while it was being created", id).WithCause(ErrCutShort)
}

// finish makes a session whose create an earlier runner did not get to
// finish, from what that create left recorded: the same session, on the
// same first task. One that cannot be finished now is kept for the next try.
func (s *Service) finish(ctx context.Context, left domain.Session) (domain.Session, error) {
	if left.Unfinished.Stopped {
		left = stoppedCreate(left, false)
		s.leave(left)
	}
	work, cut := context.WithCancelCause(ctx)
	defer cut(nil)
	c, existing := s.begin(left, cut)
	switch {
	case existing != nil:
		return *existing, nil
	case c == nil:
		return domain.Session{}, domain.ErrNotFound.WithDetail("no session %q on this host", left.ID)
	}
	return s.settle(c, func() (domain.Session, error) {
		created, err := s.create(domain.WithSession(work, left.ID), unfinishedInput(left), left)
		return created, cutShort(work, left.ID, err)
	})
}

// unfinished is what is recorded of the create for finish.
func (in CreateInput) unfinished() *domain.Unfinished {
	left := &domain.Unfinished{Existing: in.Existing, WorkspaceSlug: in.WorkspaceSlug}
	if in.Folder != "" {
		return left
	}
	for _, checkout := range in.checkouts() {
		left.Sources = append(left.Sources, domain.Source{Remote: checkout.Remote, StartCommit: checkout.StartCommit})
	}
	return left
}

// unfinishedInput is the create that left recorded, as far as create reads
// it: the names and paths are the session's already.
func unfinishedInput(left domain.Session) CreateInput {
	in := CreateInput{
		Launch: left.Launch, Branch: left.Branch,
		Existing: left.Unfinished.Existing, WorkspaceSlug: left.Unfinished.WorkspaceSlug,
	}
	for i, checkout := range left.Checkouts() {
		from := CheckoutInput{Repo: checkout.Repo, BaseBranch: checkout.BaseBranch}
		if i < len(left.Unfinished.Sources) {
			from.Remote, from.StartCommit = left.Unfinished.Sources[i].Remote, left.Unfinished.Sources[i].StartCommit
		}
		if i == 0 {
			in.Repo, in.Remote, in.BaseBranch, in.StartCommit = from.Repo, from.Remote, from.BaseBranch, from.StartCommit
			continue
		}
		in.More = append(in.More, from)
	}
	return in
}

// stageRunner runs one stage of a create, reporting it started, then landed
// or failed: the one shape a stage can have.
type stageRunner func(start domain.StageEvent, fn func() error) error

// create walks the stages. What a failed stage leaves on disk is taken over
// by the next attempt for the same session (Places.MakeSession,
// Worktrees.Add). A folder session has no clone and no worktree stage.
func (s *Service) create(ctx context.Context, in CreateInput, session domain.Session) (domain.Session, error) {
	// Where the agent will serve its conversation, chosen before the terminal
	// is made: its credentials are the terminal's environment.
	session.Launch.Server = s.agentServer(session.Agent, nil, session.Cwd())
	// Every stage runs through run, so "started, then landed or failed" is
	// the one shape a stage can have, and a new stage cannot report half of it.
	run := stageRunner(func(start domain.StageEvent, fn func() error) error {
		if ctx.Err() != nil {
			return context.Cause(ctx)
		}
		stage, started := start.Stage, s.now()
		if in.Progress != nil {
			start.Session = session.Clone()
			in.Progress(start)
		}
		if err := fn(); err != nil {
			return err
		}
		if in.Progress != nil {
			in.Progress(domain.StageEvent{
				Stage: stage, Done: true, Took: s.now().Sub(started), Session: session.Clone(),
			})
		}
		return nil
	})

	// The terminal comes first, before the repository exists. A create spends
	// its seconds on the clone and the worktree, and every one of them used to
	// be a spinner: the pane was made last, so there was nothing to look at
	// until everything was done. Made first, the reader is in the session at
	// once and watches it being built, which is the whole difference between
	// waiting and working.
	//
	// It starts in the session's folder, which holds the checkout once it is
	// made — the checkout itself is not there yet. Once it is, the pane's
	// shell is replaced by the agent started in the checkout
	// (Terminals.Launch), so nothing typed to start it is ever on the screen.
	if err := run(domain.StageEvent{Stage: domain.StageTerminal}, func() error {
		dir, err := s.makeRoom(in, session)
		if err != nil {
			return err
		}
		// A runner killed mid-create leaves its terminal behind. No session
		// is recorded in it, or this create would not have begun, so it goes:
		// tmux refuses a second one of the same name.
		if up, err := s.terminalUp(ctx, session); err != nil {
			return err
		} else if up {
			if err := s.endTerminal(ctx, session); err != nil {
				return err
			}
		}
		return s.terminals.Create(ctx, session.TmuxName(), dir, "", s.sessionEnv(session))
	}); err != nil {
		return domain.Session{}, err
	}
	// A create that ends early from here, by an error or a panic, leaves no
	// pane behind: the session never became one, and a terminal nothing is
	// running in is not a session.
	made := false
	defer func() {
		if !made {
			_ = s.terminals.Kill(context.WithoutCancel(ctx), session.TmuxName())
		}
	}()
	// The pane exists, so an attach waiting on it may go. Nothing else changes:
	// the create holds its lane to the end, so a stop, a list or an unpair
	// still see the session only once it has landed.
	s.paneReady(session)

	if err := s.checkout(ctx, in, session, run); err != nil {
		return domain.Session{}, err
	}
	session.State = domain.StateStarting
	if err := run(domain.StageEvent{Stage: domain.StageAgent}, func() error {
		// Only the command line gets the files' paths: session.Launch keeps
		// the task as typed, so a restart, by which time the files have been
		// discarded with the tmux session, names no file that is gone.
		launch := in.Launch
		if files := session.Unfinished.Files; len(files) > 0 {
			launch.Prompt = domain.PromptWithFiles(launch.Prompt, files)
		}
		launch.Server = session.Launch.Server
		s.decorate(&launch, session.Agent, session, true)
		defer s.holdLaunch(ctx, session.ID, session.Agent)()
		if ctx.Err() != nil {
			return context.Cause(ctx)
		}
		line, missing := s.commandLine(launch, session.Agent, session.ID, 0)
		if err := s.terminals.Launch(ctx, session.Target(0), session.Cwd(), line); err != nil {
			return err
		}
		if missing {
			session.Windows[0].Waiting = true
			s.openInstallTab(ctx, &session)
		}
		return nil
	}); err != nil {
		// Leave the worktree and its folder: they are on disk, the work in
		// them is the user's, and a half-created session they can see beats
		// one that vanished.
		return domain.Session{}, err
	}
	session.Unfinished = nil
	made = true
	return session, nil
}

// checkFiles refuses a first task's files before anything is made: too
// many, a type a session does not take, or bytes that are not the type they
// claim (domain.FileIs: magic bytes, or text that is only text). A create
// that would launch the task without its files is refused rather than
// started, since the task talks about them.
func (s *Service) checkFiles(files []CreateFile, prompt string) error {
	if len(files) == 0 {
		return nil
	}
	if s.files == nil {
		return domain.ErrFile.WithDetail("this runner keeps no files")
	}
	if prompt == "" {
		return domain.ErrInvalidInput.WithDetail("attached files ride a first task, and this create has none")
	}
	if len(files) > domain.CreateMaxFiles {
		return domain.ErrInvalidInput.WithDetail("a first task carries at most %d files; this one carried %d", domain.CreateMaxFiles, len(files))
	}
	for _, file := range files {
		if _, ok := domain.FileExtension(file.MediaType); !ok {
			return domain.ErrFile.WithDetail("%q is not a type a session takes", file.MediaType)
		}
		if !domain.FileIs(file.Data, file.MediaType) {
			return domain.ErrFile.WithDetail("the bytes are not %s", file.MediaType)
		}
	}
	return nil
}

// saveFiles writes the first task's files where pasted ones go and returns
// their paths.
func (s *Service) saveFiles(id string, files []CreateFile) ([]string, error) {
	if len(files) == 0 {
		return nil, nil
	}
	paths := make([]string, 0, len(files))
	for _, file := range files {
		ext, _ := domain.FileExtension(file.MediaType)
		path, err := s.files.Save(id, file.ID+ext, file.Data)
		if err != nil {
			s.discardFiles(id)
			return nil, domain.ErrFile.WithDetail("write the file: %v", err).WithCause(err)
		}
		paths = append(paths, path)
	}
	return paths, nil
}

type creation struct {
	session domain.Session
	// cut stops the create where it is, with why.
	cut    context.CancelCauseFunc
	done   chan struct{}
	result domain.Session
	err    error
	// pane is closed once the session's tmux session exists, which is well
	// before the create lands: the terminal is made before the clone runs. An
	// attach waits on it; nothing else does.
	pane chan struct{}
	// left is the session an earlier runner left unfinished under this id,
	// which this create takes over; nil for none.
	left *domain.Session
}

// creationOf is the create running for id and the account it is for; nil for
// none.
func (s *Service) creationOf(id string) (*creation, string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.creationLocked(id)
	if c == nil {
		return nil, ""
	}
	return c, c.session.Owner
}

// begin registers a create, or answers the session already recorded under its
// id (existing). Neither is an id another account holds, which is refused as
// unknown rather than handed over. The caller holds the session's turn, so no
// other create for it is running. cut stops the create, which happens at once
// when a command has come to end the session already.
func (s *Service) begin(session domain.Session, cut context.CancelCauseFunc) (c *creation, existing *domain.Session) {
	s.mu.Lock()
	defer s.mu.Unlock()
	e := s.entryLocked(session.ID)
	if e.known {
		if e.session.Owner != session.Owner {
			return nil, nil
		}
		clone := e.session.Clone()
		return nil, &clone
	}
	c = &creation{session: session, cut: cut, done: make(chan struct{}), pane: make(chan struct{})}
	if e.unfinished != nil {
		if e.unfinished.Owner != session.Owner {
			return nil, nil
		}
		c.left = e.unfinished
	}
	e.creation = c
	if e.ending > 0 {
		cut(errCut)
	}
	return c, nil
}

// paneReady releases the attaches waiting on this session's terminal: its tmux
// session exists, whatever the clone behind it is still doing. It also
// refreshes the copy the creation holds, so what an attach reads is the
// session as it is.
func (s *Service) paneReady(session domain.Session) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.creationLocked(session.ID)
	if c == nil {
		return
	}
	c.session = session
	select {
	case <-c.pane:
	default:
		close(c.pane)
	}
}

// awaitAttachable is the session an attach may use, waiting if the host is
// still making its terminal.
//
// This is the one command a session being created can serve, and waiting is
// what makes that true without a second notion of "recorded". The terminal is
// built before the clone, so an attach sent the moment the console hears about
// the session arrives while the create is still running: refusing it would
// send the browser into its reconnect ladder to wait out a clone its terminal
// never depended on, and queueing it behind the create would do the same thing
// more quietly.
//
// Only an attach waits here. Stop, List and the rest still ask for a recorded
// session, so a create that has not landed is still not a session to act on.
func (s *Service) awaitAttachable(ctx context.Context, id string) (domain.Session, error) {
	s.mu.Lock()
	if recorded, ok := s.recordLocked(id); ok {
		session := recorded.Clone()
		s.mu.Unlock()
		if !session.State.Live() {
			return domain.Session{}, domain.ErrNotRunning.WithDetail(
				"session %s is %s; restart it to attach", id, session.State)
		}
		return session, nil
	}
	c := s.creationLocked(id)
	s.mu.Unlock()
	if c == nil {
		return domain.Session{}, domain.ErrNotFound.WithDetail("no session %q on this host", id)
	}

	select {
	case <-c.pane:
	case <-c.done:
	case <-ctx.Done():
		return domain.Session{}, domain.ErrNotRunning.WithDetail(
			"session %q was still being created when the attach gave up", id)
	}

	// The create may have landed while waiting, so the record is asked first:
	// it is the session as it finally stands. A create that ended without ever
	// making a pane leaves neither, and that is a refusal.
	s.mu.Lock()
	defer s.mu.Unlock()
	if recorded, ok := s.recordLocked(id); ok {
		session := recorded.Clone()
		if !session.State.Live() {
			return domain.Session{}, domain.ErrNotRunning.WithDetail(
				"session %s is %s; restart it to attach", id, session.State)
		}
		return session, nil
	}
	select {
	case <-c.pane:
		return c.session.Clone(), nil
	default:
		return domain.Session{}, domain.ErrNotRunning.WithDetail(
			"session %q never got a terminal", id)
	}
}

// end records a create's outcome — the session, when it landed — and wakes
// every create that joined it. The record is written before the pending entry
// goes, so Get never finds neither.
func (s *Service) end(c *creation, session domain.Session, err error) {
	if err == nil {
		s.record(session)
	}
	s.mu.Lock()
	e := s.entryLocked(c.session.ID)
	e.creation = nil
	s.tidyLocked(c.session.ID)
	c.result, c.err = session, err
	s.mu.Unlock()
	close(c.done)
}

// errBroke is what the creates that joined one which panicked are answered.
var errBroke = errors.New("a bug in the runner stopped the session from being created")

// settle does the work of c and ends it with the outcome. A panic ends it too,
// on its way up: the next command for the session would wait for ever for a
// create nobody is making.
func (s *Service) settle(c *creation, work func() (domain.Session, error)) (session domain.Session, err error) {
	err = errBroke
	defer func() { s.end(c, session, err) }()
	return work()
}

// wait is a joined create: the first one's outcome, or ctx's end.
func (c *creation) wait(ctx context.Context) (domain.Session, error) {
	select {
	case <-c.done:
		return c.result, c.err
	case <-ctx.Done():
		return domain.Session{}, ctx.Err()
	}
}
