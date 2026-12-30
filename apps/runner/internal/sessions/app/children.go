package app

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf16"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// Children is how agents run agents:
// an agent in a session starts helpers as sessions of their own, sends them
// work, hears back from them and waits for them, through the runner on its
// own host. A child is recorded with its parent; it tells its parent when it
// needs attention or ends, and it ends with its parent unless it was asked to
// outlive it.
//
// It is a collaborator of the session lifecycle, not part of it: it uses the
// service's own operations (Create, Get, Refresh, Stop, List), types into a
// window through the terminals, reads what agents report, and hears every
// change as a Listener.
type Children struct {
	sessions  *Service
	terminals Terminals
	// spawner asks the control plane for a child; nil without a link.
	spawner Spawner
	// program is nil on a runner that wraps no agent: readiness is then the
	// screen's, and nothing can say whether a message set an agent working.
	program ProgramStatus
	now     func() time.Time

	// ending holds a place for each child being ended, endingAtOnce of them;
	// ended waits for them all (Settle).
	ending chan struct{}
	ended  sync.WaitGroup

	mu sync.Mutex
	// worked holds the sessions seen working since they started, which is
	// what tells a child that finished from one not started yet.
	worked map[string]bool
}

// ChildrenOptions configures Children.
type ChildrenOptions struct {
	Sessions      *Service
	Terminals     Terminals
	ProgramStatus ProgramStatus
}

// NewChildren builds the protocol and has the service tell it every change.
func NewChildren(opts ChildrenOptions) *Children {
	c := &Children{
		sessions: opts.Sessions, terminals: opts.Terminals, program: opts.ProgramStatus,
		now: opts.Sessions.now, worked: map[string]bool{},
		ending: make(chan struct{}, endingAtOnce),
	}
	opts.Sessions.Listen(c)
	return c
}

// SessionMoved implements Listener: a session seen working has started its
// work; a child that needs the person or is through tells its parent; a
// session that ended takes its children with it.
func (c *Children) SessionMoved(session domain.Session, stateChanged bool) {
	c.mu.Lock()
	switch {
	case !session.State.Live():
		delete(c.worked, session.ID)
	case session.State == domain.StateWorking:
		c.worked[session.ID] = true
	}
	c.mu.Unlock()
	if !stateChanged {
		return
	}
	c.noteParent(session)
	if !session.State.Live() {
		c.endChildren(session.ID)
	}
}

const (
	// readyWithin bounds how long a message waits for its agent to be up:
	// its first OSC 7501 report, or a screen the classifier can read. An
	// agent that is neither by then may be sitting on a dialog the person
	// has to see, and nothing is typed over it.
	readyWithin = 30 * time.Second
	// startedWithin is how long a sent message is watched for the agent to
	// start working on it.
	startedWithin = 5 * time.Second
	// pollEvery is how often a wait or a readiness check looks again.
	pollEvery = 250 * time.Millisecond
	// endWithin bounds ending one child whose parent ended, and endingAtOnce
	// how many are ended side by side.
	endWithin    = 30 * time.Second
	endingAtOnce = 4
)

// DelegateInput is one child a session's agent starts.
type DelegateInput struct {
	// Parent is the session whose agent asks; the child is its child.
	Parent string
	Agent  domain.Agent
	// Task is the child's first message, in its arguments as any launch's.
	Task string
	Name string
	// Repo and BaseBranch place the child (childPlace): by default a
	// worktree of its own of the parent's repository, cut from where the
	// parent's HEAD is; Repo names another of the parent's repositories, and
	// BaseBranch cuts from that branch on origin instead.
	Repo       string
	BaseBranch string
	// Here runs the child in the parent's own folder, beside the parent, as
	// a folder session (whose folder is never written to by the runner and
	// never removed): two agents in one tree.
	Here bool
	// OutliveParent keeps the child running when its parent ends.
	OutliveParent bool
	// Quiet sends the parent no notes about the child.
	Quiet bool
	// Keep brings the child back on its own after a reboot.
	Keep bool
}

// Spawner asks the control plane for a child session (`session.spawn`), which
// makes the child's row under the parent and sends this host its
// `session.create`. It answers the child's id, ErrSpawnUnanswered when the
// control plane cannot take the ask (no link, no answer, a parent it does not
// hold), or the control plane's refusal.
type Spawner interface {
	Spawn(ctx context.Context, ask SpawnAsk) (string, error)
}

// SpawnAsk is one child asked of the control plane: in Folder, or in a
// worktree of the parent's checkout GithubRepoID cut from StartCommit, or
// from BaseBranch when it has none.
type SpawnAsk struct {
	Parent        string
	Agent         string
	Task          string
	Name          string
	Folder        string
	GithubRepoID  int64
	BaseBranch    string
	StartCommit   string
	OutliveParent bool
	Quiet         bool
	Keep          bool
}

// ErrSpawnUnanswered is a spawn the control plane did not take: the child is
// made on this host alone, as before there was a control plane to ask.
var ErrSpawnUnanswered = errors.New("the control plane did not take the spawn")

// SetSpawner gives Delegate the control plane to ask; the link sets it once
// it is up.
func (c *Children) SetSpawner(s Spawner) {
	c.mu.Lock()
	c.spawner = s
	c.mu.Unlock()
}

// Delegate starts a child session for a live parent.
//
// A parent the control plane knows asks it for the child, so the child is a
// session the console lists under its parent and the control plane's caps
// hold; the child is then made here by the `session.create` that follows,
// and Delegate waits for it. Without a link, or without an answer, the child
// is made here alone, as it was before; a refusal is the agent's to read.
func (c *Children) Delegate(ctx context.Context, in DelegateInput) (domain.Session, error) {
	parent, err := c.sessions.Get(in.Parent)
	if err != nil {
		return domain.Session{}, err
	}
	if !parent.State.Live() {
		return domain.Session{}, domain.ErrNotRunning.WithDetail("session %s is %s", parent.ID, parent.State)
	}
	if strings.TrimSpace(in.Task) == "" {
		return domain.Session{}, domain.ErrInvalidInput.WithDetail("a child needs a task")
	}
	if in.Agent != "" && in.Agent.DropsTask() {
		return domain.Session{}, domain.ErrInvalidInput.WithDetail("%s takes no task on its command line, so a child on it would start idle", in.Agent)
	}
	place, err := c.placeOf(ctx, parent, in)
	if err != nil {
		return domain.Session{}, err
	}
	if session, asked, err := c.spawn(ctx, parent, in, place); asked {
		return session, err
	}
	create := CreateInput{
		Agent: in.Agent, Name: in.Name, Launch: domain.Launch{Prompt: in.Task},
		Parent: parent.ID, OutliveParent: in.OutliveParent, Quiet: in.Quiet, Keep: in.Keep,
		// A child reports on its parent's link: it is the parent's account's.
		Owner: parent.Owner,
		// And signs its commits as its parent's do.
		GitAuthor: parent.GitAuthor,
		Tenant:    domain.Tenant{Account: parent.AccountID, Workspace: parent.WorkspaceID},
	}
	place.create(&create)
	return c.sessions.Create(ctx, create)
}

// childPlace is where a child runs: in folder, the parent's own, or in a
// worktree of its own of repo, cut from from, or from base when from is
// empty. githubRepoID is the control plane's id for repo, when the parent's
// checkout of it has one.
type childPlace struct {
	folder       string
	repo         string
	githubRepoID int64
	base         string
	from         string
}

// create puts the place on a child made here. The store is found by GitHub's
// id when the repository was renamed since the parent's was made, so the
// child shares the parent's.
func (p childPlace) create(in *CreateInput) {
	if p.folder != "" {
		in.Folder = p.folder
		return
	}
	in.Repo, in.GithubRepoID, in.BaseBranch, in.StartCommit = p.repo, p.githubRepoID, p.base, p.from
}

// ask puts the place on an ask to the control plane, which knows a
// repository by its id alone: false when it has none, and the child is made
// here instead.
func (p childPlace) ask(ask *SpawnAsk) bool {
	switch {
	case p.folder != "":
		ask.Folder = p.folder
	case p.githubRepoID == 0:
		return false
	default:
		ask.GithubRepoID, ask.BaseBranch, ask.StartCommit = p.githubRepoID, p.base, p.from
	}
	return true
}

// placeOf decides where a child runs. By default it gets a worktree of its
// own of its parent's repository, cut from the commit the parent's HEAD is
// at, so it starts from the parent's committed work and the two never write
// over each other's files; what the parent has not committed stays the
// parent's. A parent in a plain folder, or over several repositories with no
// Repo named, has no one repository to cut from, and shares its folder, as
// a child asked to run Here does.
func (c *Children) placeOf(ctx context.Context, parent domain.Session, in DelegateInput) (childPlace, error) {
	if in.Here {
		if in.Repo != "" || in.BaseBranch != "" {
			return childPlace{}, domain.ErrInvalidInput.WithDetail(
				"a child runs here, in its parent's folder, or in a worktree of its own (a repository, a base branch); not both")
		}
		return childPlace{folder: parent.Cwd()}, nil
	}
	checkouts := parent.Checkouts()
	repo := in.Repo
	if repo == "" {
		if len(checkouts) != 1 {
			return childPlace{folder: parent.Cwd()}, nil
		}
		repo = checkouts[0].Repo
	}
	place := childPlace{repo: repo, base: in.BaseBranch}
	if at := slices.IndexFunc(checkouts, func(c domain.Checkout) bool { return c.Repo == repo }); at >= 0 {
		checkout := checkouts[at]
		place.githubRepoID = checkout.GithubRepoID
		if place.base == "" {
			place.base = checkout.BaseBranch
		}
		if in.Repo == "" && in.BaseBranch == "" {
			head, err := c.sessions.worktrees.Head(ctx, checkout.Worktree)
			if err != nil {
				return childPlace{}, domain.ErrInvalidInput.WithDetail(
					"the parent's HEAD in %s cannot be read, so there is nothing to cut the child's worktree from: %v; "+
						"run the child here, in the parent's folder, or name a base branch", checkout.Worktree, err).WithCause(err)
			}
			place.from = head
		}
	}
	if place.base == "" {
		place.base = parent.BaseBranch
	}
	return place, nil
}

// childNameMax is the control plane's bound on a session's name, in UTF-16
// code units as its schema counts them.
const childNameMax = 200

// spawn asks the control plane for the child and waits for its create to
// make it here. asked is false when the child is to be made here instead:
// no spawner, a parent the control plane never knew, a repository the
// control plane has no id for, or an ask it did not take.
func (c *Children) spawn(ctx context.Context, parent domain.Session, in DelegateInput, place childPlace) (domain.Session, bool, error) {
	c.mu.Lock()
	spawner := c.spawner
	c.mu.Unlock()
	if spawner == nil || !domain.KnownToControlPlane(parent.ID) {
		return domain.Session{}, false, nil
	}
	// The control plane takes a session's first task and name at these
	// bounds, as it does from the console; a longer one would be dropped
	// unread there and leave the agent waiting out the ask.
	if len(in.Task) > domain.FirstPromptMaxBytes {
		return domain.Session{}, true, domain.ErrInvalidInput.WithDetail(
			"a child's task is at most %d bytes, this one is %d; write the rest to a file in the folder and name it in the task",
			domain.FirstPromptMaxBytes, len(in.Task))
	}
	if len(utf16.Encode([]rune(in.Name))) > childNameMax {
		return domain.Session{}, true, domain.ErrInvalidInput.WithDetail("a child's name is at most %d characters", childNameMax)
	}
	agent := in.Agent
	if agent == "" {
		agent = domain.AgentClaude
	}
	ask := SpawnAsk{
		Parent: parent.ID, Agent: agent.CatalogID(), Task: in.Task, Name: in.Name,
		OutliveParent: in.OutliveParent, Quiet: in.Quiet, Keep: in.Keep,
	}
	if !place.ask(&ask) {
		return domain.Session{}, false, nil
	}
	id, err := spawner.Spawn(ctx, ask)
	if errors.Is(err, ErrSpawnUnanswered) {
		return domain.Session{}, false, nil
	}
	if err != nil {
		return domain.Session{}, true, err
	}
	session, err := c.created(ctx, id)
	return session, true, err
}

// created waits for a spawned child's create to reach this host and record
// it, as long as a message waits for an agent to be up.
func (c *Children) created(ctx context.Context, id string) (domain.Session, error) {
	deadline := c.now().Add(readyWithin)
	for {
		if session, err := c.sessions.Get(id); err == nil {
			return session, nil
		}
		if !c.now().Before(deadline) {
			return domain.Session{}, domain.ErrNotFound.WithDetail("the control plane started child %s, but its create has not reached this host yet; try `runner sessions children` in a moment", id)
		}
		select {
		case <-ctx.Done():
			return domain.Session{}, ctx.Err()
		case <-time.After(pollEvery):
		}
	}
}

// Of lists a session's children, newest first.
func (c *Children) Of(id string) []domain.Session {
	var out []domain.Session
	for _, session := range c.sessions.List() {
		if session.Parent == id {
			out = append(out, session)
		}
	}
	return out
}

// Told is what a message typed into an agent came to.
type Told struct {
	// Started says whether the agent began working on it soon after; nil
	// when the agent reports no status, so nothing can be said.
	Started *bool `json:"started"`
}

// Tell types a message into a session's agent the way another program
// should: once the agent is up, as a paste, then the agent's own submit key
// after its paste gap (domain.Agent.Input).
func (c *Children) Tell(ctx context.Context, id, text string) (Told, error) {
	session, err := c.sessions.Get(id)
	if err != nil {
		return Told{}, err
	}
	if !session.State.Live() {
		return Told{}, domain.ErrNotRunning.WithDetail("session %s is %s", id, session.State)
	}
	text = strings.TrimSpace(text)
	if text == "" {
		return Told{}, domain.ErrInvalidInput.WithDetail("nothing to send")
	}
	if err := c.sessions.agentMissing(session, 0); err != nil {
		return Told{}, err
	}
	if err := c.awaitReady(ctx, id); err != nil {
		return Told{}, err
	}
	turn := c.turnOf(id)
	input := session.Agent.Input()
	// A paste cannot end itself early: the closing bracket is the terminal's.
	text = strings.ReplaceAll(text, "\x1b[201~", "")
	if input.Clear != "" {
		if err := c.terminals.SendKeys(ctx, session.Target(0), input.Clear); err != nil {
			return Told{}, err
		}
		// The agent empties its prompt on its next render, and words that
		// arrive before it land in the prompt it has not emptied yet.
		if !sleep(ctx, input.ClearSettle) {
			return Told{}, ctx.Err()
		}
	}
	if err := c.terminals.Paste(ctx, session.Target(0), "tell-"+id+fmt.Sprint(c.now().UnixNano()), text); err != nil {
		return Told{}, err
	}
	if !sleep(ctx, input.PasteGap) {
		return Told{}, ctx.Err()
	}
	if err := c.terminals.SendKeys(ctx, session.Target(0), input.Submit); err != nil {
		return Told{}, err
	}
	return Told{Started: c.started(ctx, id, turn)}, nil
}

// Report is a child's message to its parent, delivered into the parent's
// input marked as the child's, so the parent's agent reads it as a report
// rather than as the person typing.
func (c *Children) Report(ctx context.Context, childID, text string) (Told, error) {
	child, err := c.sessions.Get(childID)
	if err != nil {
		return Told{}, err
	}
	if child.Parent == "" {
		return Told{}, domain.ErrNotFound.WithDetail("session %s has no parent to report to", childID)
	}
	return c.Tell(ctx, child.Parent, note(child.ID, "", text))
}

// Wait returns once each of the children has settled: ended, blocked on the
// person, or finished a turn it started. ids empty waits for all of them.
func (c *Children) Wait(ctx context.Context, parent string, ids []string) ([]domain.Session, error) {
	if _, err := c.sessions.Get(parent); err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		for _, child := range c.Of(parent) {
			ids = append(ids, child.ID)
		}
	}
	for _, id := range ids {
		child, err := c.sessions.Get(id)
		if err != nil {
			return nil, err
		}
		if child.Parent != parent {
			return nil, domain.ErrNotFound.WithDetail("session %s is not a child of %s", id, parent)
		}
	}
	for {
		out := make([]domain.Session, 0, len(ids))
		settled := true
		for _, id := range ids {
			child, err := c.sessions.Refresh(ctx, id)
			if err != nil {
				child, _ = c.sessions.Get(id)
			}
			out = append(out, child)
			settled = settled && c.settled(child)
		}
		if settled {
			return out, nil
		}
		if !sleep(ctx, pollEvery) {
			return out, ctx.Err()
		}
	}
}

// settled is a child the parent can act on.
func (c *Children) settled(child domain.Session) bool {
	switch {
	case !child.State.Live(), child.State == domain.StateBlocked:
		return true
	case child.State == domain.StateDone:
		// A turn ended, whether or not a refresh saw it running.
		return true
	case child.State == domain.StateIdle:
		// Idle before its first turn is a child that has not started yet.
		// It has, when a refresh saw it working or when its own report has
		// counted a turn, which outlives a turn shorter than a refresh and a
		// runner restart.
		if c.turnOf(child.ID) > 0 {
			return true
		}
		c.mu.Lock()
		defer c.mu.Unlock()
		return c.worked[child.ID]
	}
	return false
}

// awaitReady waits for a session's agent to be up: its first report, or a
// screen the classifier reads as anything but starting.
func (c *Children) awaitReady(ctx context.Context, id string) error {
	deadline := time.Now().Add(readyWithin)
	for {
		if c.program != nil {
			if report, ok := c.program.Read(id); ok && report.Reported {
				return nil
			}
		}
		session, err := c.sessions.Refresh(ctx, id)
		if err == nil {
			switch session.State {
			case domain.StateWorking, domain.StateBlocked, domain.StateIdle, domain.StateDone:
				return nil
			}
			if !session.State.Live() {
				return domain.ErrNotRunning.WithDetail("session %s is %s", id, session.State)
			}
		}
		if time.Now().After(deadline) {
			return domain.ErrNotReady.WithDetail(
				"the agent in session %s is not up after %s; it may be waiting on a dialog, read its screen first", id, readyWithin)
		}
		if !sleep(ctx, pollEvery) {
			return ctx.Err()
		}
	}
}

// turnOf is the agent's turn counter, or -1 when it reports none.
func (c *Children) turnOf(id string) int {
	if c.program == nil {
		return -1
	}
	report, ok := c.program.Read(id)
	if !ok {
		return -1
	}
	return report.Turn
}

// started watches whether a message set the agent working: its report says
// working, or its turn moved on (a turn that was over before the next look).
func (c *Children) started(ctx context.Context, id string, turn int) *bool {
	if turn < 0 {
		return nil
	}
	deadline := time.Now().Add(startedWithin)
	for {
		if report, ok := c.program.Read(id); ok {
			root, _ := report.Root()
			if root.State == "working" || report.Turn > turn {
				yes := true
				return &yes
			}
		}
		if time.Now().After(deadline) || !sleep(ctx, pollEvery) {
			no := false
			return &no
		}
	}
}

// noteParent tells a child's parent what the child came to, when it needs
// the person (blocked) or is through (done, ended), and the parent wants
// notes. It runs on its own: a parent that is busy, or not up, must not hold
// the refresh that noticed.
func (c *Children) noteParent(child domain.Session) {
	if child.Parent == "" || child.Quiet {
		return
	}
	var said string
	switch {
	case !child.State.Live():
		said = string(child.State)
	case child.State == domain.StateBlocked, child.State == domain.StateDone:
		said = string(child.State)
	default:
		return
	}
	text := ""
	if child.Program != nil {
		text = child.Program.Says()
	}
	ctx, cancel := context.WithTimeout(context.Background(), readyWithin+startedWithin)
	crash.Go("telling a session of its child", func() {
		defer cancel()
		_, _ = c.Tell(ctx, child.Parent, note(child.ID, said, text))
	})
}

// endChildren stops a session's children that were not asked to outlive it,
// once it has ended. Their checkouts stay, as any stop leaves them.
//
// Which children is settled here, so one started after the parent came back
// is not among them; ending them runs on its own, side by side: a terminal
// that will not end must not hold the refresh that noticed, which every other
// session's state waits on.
func (c *Children) endChildren(parent string) {
	for _, child := range c.Of(parent) {
		if child.OutliveParent || !child.State.Live() {
			continue
		}
		crash.GoIn(&c.ended, "ending a child session", func() {
			c.ending <- struct{}{}
			defer func() { <-c.ending }()
			ctx, cancel := context.WithTimeout(context.Background(), endWithin)
			defer cancel()
			_, _ = c.sessions.Stop(ctx, child.ID)
		})
	}
}

// Settle waits for the children being ended because their parent did: a
// runner that exits before then would leave them running, with nothing to
// end them later.
func (c *Children) Settle() { c.ended.Wait() }

// note is a child's message as its parent reads it: marked as the child's,
// with the state it came to when the runner wrote it.
func note(from, state, text string) string {
	attrs := fmt.Sprintf("from=%q", from)
	if state != "" {
		attrs += fmt.Sprintf(" state=%q", state)
	}
	return fmt.Sprintf("<oppenheimer %s>%s</oppenheimer>", attrs, text)
}

// sleep waits d unless ctx ends first, and says whether it waited.
func sleep(ctx context.Context, d time.Duration) bool {
	if d <= 0 {
		return ctx.Err() == nil
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}
