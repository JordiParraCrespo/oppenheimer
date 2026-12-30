package app

import (
	"context"
	"errors"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
)

// Options configure the update service.
type Options struct {
	Releases   Releases
	Binaries   Binaries
	Restarter  Restarter
	State      StateStore
	Activities Activities
	// Version is the running binary's version.
	Version string
	// Channel and Pinned come from the host's identity; the composition
	// root reads them, so this context never touches pairing's files.
	Channel string
	// Pinned is the version the host is held at now, empty for none. It is
	// asked at every check: `runner update --pin` sets it from another
	// process while the daemon runs. Nil is a host with no pin.
	Pinned func() string
	Now    func() time.Time
}

// Service is the update use cases.
type Service struct {
	releases   Releases
	binaries   Binaries
	restarter  Restarter
	state      StateStore
	activities Activities
	version    string
	channel    string
	pinned     func() string
	now        func() time.Time
	// applying lets one Apply or Rollback run at a time in this process: the
	// periodic loop and the console's Update now would otherwise stage the
	// same version into the same files and swap `current` over each other.
	// A channel rather than a mutex, so a caller whose context ends while
	// waiting stops waiting.
	applying chan struct{}
	// refused holds at most one word from the control plane that this version
	// is too old to talk to.
	refused chan struct{}
}

// New builds the service.
func New(opts Options) *Service {
	now := opts.Now
	if now == nil {
		now = time.Now
	}
	activities := opts.Activities
	if activities == nil {
		activities = IdleActivity{}
	}
	pinned := opts.Pinned
	if pinned == nil {
		pinned = func() string { return "" }
	}
	return &Service{
		releases: opts.Releases, binaries: opts.Binaries, restarter: opts.Restarter,
		state: opts.State, activities: activities,
		version: opts.Version, channel: opts.Channel, pinned: pinned, now: now,
		applying: make(chan struct{}, 1), refused: make(chan struct{}, 1),
	}
}

// WaitFor makes automatic updates wait for a quiet moment as activities tells
// it. The daemon calls it before anything can apply an update; a person's
// `runner update` leaves it out and does not wait.
func (s *Service) WaitFor(activities Activities) { s.activities = activities }

// NoteRefused records that the control plane refused this version as too old.
// It never blocks: a refusal nobody has read yet already says the same.
func (s *Service) NoteRefused() {
	select {
	case s.refused <- struct{}{}:
	default:
	}
}

// Refused delivers the refusals NoteRefused recorded.
func (s *Service) Refused() <-chan struct{} { return s.refused }

// Check asks what this host is offered and decides what to do about it,
// without changing anything. It is what `runner update --check` prints and
// the first step of Apply.
func (s *Service) Check(ctx context.Context) (domain.Plan, error) {
	plan, _, err := s.check(ctx, false)
	return plan, err
}

// check also answers the record the plan was made on.
func (s *Service) check(ctx context.Context, refused bool) (domain.Plan, domain.State, error) {
	release, err := s.releases.Fetch(ctx, s.channel)
	if err != nil {
		return domain.Plan{}, domain.State{}, err
	}
	activity := s.activities.Snapshot(ctx)
	state, _ := s.state.Load()
	plan := domain.Decide(domain.Host{
		Version: s.version, Pinned: s.pinned(), Refused: refused, Activity: activity, State: state,
	}, release, s.now())
	if plan.Action == domain.ActionNone && release.Version == s.version && s.binaries.NeedsReinstall() {
		plan = domain.DecideReinstall(s.version, release, state, activity, s.now())
	}
	return plan, state, nil
}

// noteWaiting remembers when waiting for a quiet moment started, so its cap
// survives restarts. A plan to apply now leaves it alone: the update's own
// record replaces it, and one that fails to download goes on waiting.
func (s *Service) noteWaiting(plan domain.Plan, state domain.State) {
	switch {
	case plan.Action == domain.ActionUpdate && state.WaitingSince.IsZero():
		state.WaitingSince = s.now().UTC()
	case (plan.Action == domain.ActionNone || plan.Action == domain.ActionBlocked) && !state.WaitingSince.IsZero():
		state.WaitingSince = time.Time{}
	default:
		return
	}
	_ = s.state.Save(state)
}

// ApplyOptions tune a manual run.
type ApplyOptions struct {
	// Force applies a plan that would otherwise wait for a quiet moment or
	// respect a pin. It is what the console's Update now button and the CLI
	// `--force` mean; it never skips a signature or a digest.
	Force bool
	// KeepPin narrows Force to the safe window: a pinned host still refuses.
	// It is what a console request that names no version means — "the newest
	// now", not "past the pin someone set on this host".
	// A release that rolled back here is not a pin: Force tries it again.
	KeepPin bool
	// Refused says the control plane will not talk to this version, so the
	// update waits for neither a quiet moment nor a pin.
	Refused bool
}

// Apply performs the update: stage, verify, self-check, promote, activate,
// restart. It returns the plan it acted on. The restart ends this process, so
// anything after it happens in the next one, driven by NoteBoot.
//
// Applies run one at a time: a second caller waits for the first, then checks
// afresh — so a forced Update now that arrives while the loop is applying
// runs after it, finding the host current if the first got as far as a
// restart, or trying again if it failed.
func (s *Service) Apply(ctx context.Context, opts ApplyOptions) (domain.Plan, error) {
	if err := s.lock(ctx); err != nil {
		return domain.Plan{}, err
	}
	defer s.unlock()
	plan, state, err := s.check(ctx, opts.Refused)
	if err != nil {
		return domain.Plan{}, err
	}
	s.noteWaiting(plan, state)
	switch plan.Action {
	case domain.ActionNone:
		return plan, nil
	case domain.ActionBlocked:
		if !opts.Force || (opts.KeepPin && !plan.RolledBack) {
			return plan, domain.ErrBlocked.WithDetail("%s", plan.Reason)
		}
	case domain.ActionUpdate:
		if !opts.Force {
			return plan, nil // wait for a quiet moment; the loop will come back
		}
	case domain.ActionUpdateNow:
	}

	staged, err := s.binaries.Stage(ctx, plan.Release.Artifact, plan.Release.Version)
	if err != nil {
		return plan, err
	}
	promoted := false
	defer func() {
		if !promoted {
			_ = s.binaries.Discard(staged)
		}
	}()
	if err := s.binaries.SelfCheck(ctx, staged); err != nil {
		return plan, domain.ErrSelfCheck.WithDetail(
			"the %s binary did not pass its own self-check, so it was not activated: %v", plan.Release.Version, err).WithCause(err)
	}
	if err := s.binaries.Promote(staged, plan.Release.Version); err != nil {
		return plan, domain.ErrActivate.WithDetail("%v", err).WithCause(err)
	}
	promoted = true

	// Record the pending update *before* activating: if the swap or the
	// restart is interrupted, the next boot still knows what was going on.
	now := s.now().UTC()
	if err := s.state.Save(domain.State{
		From: s.lastGood(state), To: plan.Release.Version, Phase: domain.PhasePending,
		StartedAt: now, ChangedAt: now,
	}); err != nil {
		return plan, domain.ErrActivate.WithDetail("record the update: %v", err).WithCause(err)
	}
	if err := s.binaries.Activate(plan.Release.Version); err != nil {
		return plan, domain.ErrActivate.WithDetail("%v", err).WithCause(err)
	}
	if s.restarter != nil {
		if err := s.restart(ctx); err != nil {
			// The symlink already points at the new version, so the next
			// time the service manager starts the runner — including
			// KeepAlive or Restart=always after this process exits — it
			// runs it. Report, do not roll back.
			return plan, domain.ErrActivate.WithDetail(
				"%s is installed and linked, but the service manager refused a restart: %v", plan.Release.Version, err).WithCause(err)
		}
	}
	return plan, nil
}

// NoteBoot is called once per start by the daemon. It counts this boot
// against a pending update and rolls back when the new version has used up
// its attempts — which is how a release that crashes on one distro stops
// being that host's problem without anyone logging in.
//
// A boot that rolled back returns a state for which ShouldRollBack is true: the
// caller stops there, and the service manager starts the previous version.
//
// It also sweeps staging of what earlier runs left there.
func (s *Service) NoteBoot(ctx context.Context) (domain.State, error) {
	_ = s.binaries.SweepStaging()
	state, err := s.state.Load()
	if err != nil || state.Phase != domain.PhasePending {
		return state, nil //nolint:nilerr // no pending update is the normal path, not a failure
	}
	if state.To != s.version {
		// We are not running what the update installed. With its attempts
		// spent it was rolled back, and only the record of that was lost.
		if state.ShouldRollBack(state.To) {
			state.Phase, state.ChangedAt, state.Error = domain.PhaseRolled, s.now().UTC(), didNotStayUp
			return state, s.state.Save(state)
		}
		// Otherwise a manual change happened. Close the record rather than
		// counting boots of an unrelated binary.
		state.Phase, state.ChangedAt = domain.PhaseFailed, s.now().UTC()
		state.Error = "booted " + s.version + " while " + state.To + " was pending"
		return state, s.state.Save(state)
	}
	state.Attempts++
	state.ChangedAt = s.now().UTC()
	if err := s.state.Save(state); err != nil {
		return state, err
	}
	if state.ShouldRollBack(s.version) {
		return state, s.rollBack(ctx, state, didNotStayUp)
	}
	return state, nil
}

// didNotStayUp is why a release rolled back on its own.
const didNotStayUp = "the new version did not stay up"

// NoteStop takes back this boot's attempt when the process was asked to stop:
// a restart or a reboot before the health gate says nothing about the new
// version. A process that crashes never gets here, so its attempt stands.
func (s *Service) NoteStop() error {
	err := s.settle(func(state domain.State) error {
		if state.Attempts == 0 {
			return nil
		}
		state.Attempts--
		state.ChangedAt = s.now().UTC()
		return s.state.Save(state)
	})
	if errors.Is(err, ErrApplying) {
		// The stop is most likely that update's own restart.
		return nil
	}
	return err
}

// Pending reports an update to the running version that is not closed yet.
func (s *Service) Pending() bool {
	state, err := s.state.Load()
	return err == nil && s.gates(state)
}

// gates reports whether state is of an update to the running version that is
// still waiting for its health gate.
func (s *Service) gates(state domain.State) bool {
	return state.Phase == domain.PhasePending && state.To == s.version
}

// lastGood is the version a rollback of the next update returns to: the
// running one, unless that is itself an update nobody knows to be good yet.
func (s *Service) lastGood(state domain.State) string {
	if s.gates(state) && state.From != "" {
		return state.From
	}
	return s.version
}

// NoteStayedUp says the new binary has been up for the health gate, though it
// has not reached the control plane yet: that it crashes at start is ruled
// out, so its attempts start over and a host that is offline for days is not
// rolled back by its reboots.
func (s *Service) NoteStayedUp() error {
	return s.settle(func(state domain.State) error {
		if state.Attempts == 0 {
			return nil
		}
		state.Attempts, state.ChangedAt = 0, s.now().UTC()
		return s.state.Save(state)
	})
}

// RollBackUnlinked goes back to the version before because this one cannot
// link to the control plane.
func (s *Service) RollBackUnlinked(ctx context.Context) error {
	return s.settle(func(state domain.State) error {
		if state.From == "" {
			return nil
		}
		return s.rollBack(ctx, state, couldNotLink)
	})
}

// couldNotLink is why a release that stays up still rolled back.
const couldNotLink = "the new version could not link to the control plane"

// ErrApplying is an update being applied while this one was to be settled. The
// record may be that one's now, or this one's still, if it comes to nothing.
var ErrApplying = errors.New("an update is being applied")

// settle runs do on the record of the update to the running version while it
// is pending, and does nothing when none is.
func (s *Service) settle(do func(state domain.State) error) error {
	select {
	case s.applying <- struct{}{}:
		defer s.unlock()
	default:
		return ErrApplying
	}
	state, err := s.state.Load()
	if err != nil || !s.gates(state) {
		return nil //nolint:nilerr // nothing pending is the normal path
	}
	return do(state)
}

// MarkHealthy closes a pending update once the new binary passed the health
// gate. Until it is called, another boot counts as a failed attempt.
func (s *Service) MarkHealthy() error { return s.settle(s.close) }

func (s *Service) close(state domain.State) error {
	state = state.Healthy(s.now().UTC())
	if err := s.state.Save(state); err != nil {
		return err
	}
	// Keep the running version and the one a rollback would return to.
	return s.binaries.Prune(state.To, state.From)
}

// Rollback returns to the previous version on request. It waits for an Apply
// in flight, as another Apply would.
func (s *Service) Rollback(ctx context.Context) error {
	if err := s.lock(ctx); err != nil {
		return err
	}
	defer s.unlock()
	state, err := s.state.Load()
	if err != nil {
		return domain.ErrRolledBack.WithDetail("%v", err).WithCause(err)
	}
	if state.From == "" {
		return domain.ErrBlocked.WithDetail("there is no previous version on this host to roll back to")
	}
	return s.rollBack(ctx, state, domain.RolledBackByHand)
}

// lock takes the apply slot, or gives up when ctx ends first.
func (s *Service) lock(ctx context.Context) error {
	select {
	case s.applying <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (s *Service) unlock() { <-s.applying }

// restart asks the service manager for the restart. When the runner restarts
// itself, being asked to stop is that restart arriving: it ends ctx, and the
// command that asked with it, which is not a refusal.
func (s *Service) restart(ctx context.Context) error {
	if err := s.restarter.Restart(ctx); err != nil && ctx.Err() == nil {
		return err
	}
	return nil
}

func (s *Service) rollBack(ctx context.Context, state domain.State, reason string) error {
	activate := s.binaries.Activate
	if state.From == state.To {
		// A reinstall: the version is the same, and what worked was its
		// bare binary.
		activate = s.binaries.ActivateBinary
	}
	if err := activate(state.From); err != nil {
		return domain.ErrRolledBack.WithDetail(
			"could not return to %s: %v", state.From, err).WithCause(err)
	}
	state.Phase, state.ChangedAt = domain.PhaseRolled, s.now().UTC()
	state.Error = reason
	if err := s.state.Save(state); err != nil {
		return err
	}
	if s.restarter == nil {
		return nil
	}
	if err := s.restart(ctx); err != nil {
		return domain.ErrRolledBack.WithDetail(
			"rolled back to %s but the service manager refused a restart: %v", state.From, err).WithCause(err)
	}
	return nil
}

// State exposes the record for `runner status`.
func (s *Service) State() (domain.State, error) {
	return s.state.Load()
}
