// Package domain is the update policy: what a release is, whether this host
// should take it, when it is safe to, and what a failed update looks like on
// the way back. It contains no I/O — the manifest arrives already verified,
// because verification is a mechanism and lives in packages/go/selfupdate.
package domain

import (
	"cmp"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Timings of the update loop. They are policy, so they live here and are
// referenced by the daemon rather than redeclared in it.
const (
	// CheckInterval is how often a runner asks whether there is a newer
	// version, on top of the check at boot and any heartbeat hint.
	CheckInterval = 6 * time.Hour
	// QuietInterval is how often a runner holding an update back looks again
	// for a quiet moment.
	QuietInterval = 5 * time.Minute
	// RefusedInterval is the least time between two checks of a runner the
	// control plane refuses, which hears so again on every redial.
	RefusedInterval = 5 * time.Minute
	// SafeWindowCap is how long an update waits for a quiet moment before
	// applying anyway. A day of busy sessions is not a reason to run an old
	// runner forever.
	SafeWindowCap = 24 * time.Hour
	// UrgentDelay is the longest an urgent or required update waits.
	UrgentDelay = 15 * time.Minute
	// BootDeadline is how long the new binary has to come up.
	BootDeadline = 60 * time.Second
	// HealthGate is how long it must stay up before the update counts. It
	// must have reached the control plane as well: a host nobody can reach is
	// not a healthy one, however long its process lives.
	HealthGate = 5 * time.Minute
	// UnlinkedInterval is how often a new binary that stayed up but has not
	// reached the control plane looks again.
	UnlinkedInterval = time.Minute
	// MaxLinkFaults is how many times in a row a new binary may fail to link
	// on its own account, refused by the control plane or by a bug, before the
	// runner goes back to the version before.
	MaxLinkFaults = 5
	// MaxAttempts is how many times a pending update may boot, without being
	// asked to stop, before the runner decides the new version is the problem
	// and rolls back.
	MaxAttempts = 2
	// KeepVersions is how many installed versions survive a prune: the
	// running one and the one a rollback returns to.
	KeepVersions = 2
)

var (
	ErrNoRelease   = errors.New("no release is available for this host")
	ErrNotNewer    = errors.New("the offered version is not newer")
	ErrPinned      = errors.New("this host is pinned to a version")
	ErrUnsupported = errors.New("this runner is older than the control plane supports")
)

// Artifact is one downloadable build, already narrowed to this host's target.
type Artifact struct {
	URL    string
	SHA256 string
	Size   int64
}

// Release is a verified manifest, reduced to what the policy needs.
type Release struct {
	Channel      string
	Version      string
	MinSupported string
	Notes        string
	Artifact     Artifact
	// Urgent marks a release that skips the safe window: a security fix, or
	// a control plane that will not talk to this version any more.
	Urgent bool
}

// Activity is what the host is doing right now, and the only input to the
// safe window.
type Activity struct {
	WorkingSessions int
	AttachedClients int
	// Unknown is a host whose activity could not be read. It is not quiet:
	// the cap on the wait is what keeps it from never updating.
	Unknown bool
}

// Quiet reports a moment where restarting the runner costs nothing visible.
// Sessions themselves survive either way — they live in tmux — but a person
// watching a terminal would see a reconnect, and that is worth waiting out.
func (a Activity) Quiet() bool {
	return !a.Unknown && a.WorkingSessions == 0 && a.AttachedClients == 0
}

// Action is what Plan decided.
type Action string

const (
	// ActionNone: nothing to do.
	ActionNone Action = "none"
	// ActionUpdate: a newer version exists and should be taken at a quiet
	// moment, or once the wait has run out.
	ActionUpdate Action = "update"
	// ActionUpdateNow: apply without waiting — urgent, required, or asked
	// for by a human.
	ActionUpdateNow Action = "now"
	// ActionBlocked: an update is available but this host will not take it.
	ActionBlocked Action = "blocked"
)

// Plan is the decision, with the reason a human should be shown.
type Plan struct {
	Action  Action
	From    string
	To      string
	Reason  string
	Release Release
	// RolledBack marks a plan blocked because this release already failed on
	// this host. A person asking may try it again; the loop may not.
	RolledBack bool
}

// Host is what the decision needs to know about the machine it is for.
type Host struct {
	// Version is the running one.
	Version string
	// Pinned is the version the host is held at, if any.
	Pinned string
	// Refused is a control plane that will not talk to Version.
	Refused  bool
	Activity Activity
	// State is the last update's record.
	State State
}

// Decide answers whether this host takes this release.
//
// The order matters. A runner the control plane refuses to talk to is broken
// now, so it updates whatever else is true — including a pin, which is a
// preference, not a reason to stay unreachable. Only a release that already
// rolled back here is not taken even then: installing it again ends in the
// same rollback.
func Decide(host Host, release Release, now time.Time) Plan {
	current := host.Version
	plan := Plan{From: current, To: release.Version, Release: release}
	if release.Version == "" {
		plan.Action, plan.Reason = ActionNone, "no release is available for this host"
		return plan
	}
	newer := Compare(release.Version, current) > 0
	rolledBack := newer && host.State.rolledBackFrom(release.Version)
	if !rolledBack {
		if release.MinSupported != "" && Compare(current, release.MinSupported) < 0 {
			plan.Action = ActionUpdateNow
			plan.Reason = fmt.Sprintf("this runner is %s and the control plane requires at least %s", current, release.MinSupported)
			return plan
		}
		if host.Refused && newer {
			plan.Action = ActionUpdateNow
			plan.Reason = fmt.Sprintf("the control plane refuses %s as too old", current)
			return plan
		}
	}
	if host.Pinned != "" {
		plan.Action = ActionBlocked
		plan.To = host.Pinned
		plan.Reason = fmt.Sprintf("this host is pinned to %s; run `runner update --unpin` to follow the channel again", host.Pinned)
		return plan
	}
	if !newer {
		plan.Action, plan.Reason = ActionNone, fmt.Sprintf("%s is already the newest version on the %s channel", current, release.Channel)
		return plan
	}
	if rolledBack {
		plan.Action, plan.RolledBack = ActionBlocked, true
		plan.Reason = fmt.Sprintf("%s was rolled back on this host (%s), so it waits for a newer release; `runner update --force` installs it again",
			release.Version, host.State.Error)
		return plan
	}
	return whenToApply(plan, release, host.Activity, host.State.WaitingSince, now)
}

// DecideReinstall answers when to install the running version again, for a
// host where it is installed in a form the platform no longer runs (a bare
// binary on macOS). It waits for a quiet moment, capped, as an update does,
// and is never tried again once a reinstall of this version rolled back:
// the next release installs in the new form anyway.
func DecideReinstall(current string, release Release, state State, activity Activity, now time.Time) Plan {
	plan := Plan{From: current, To: release.Version, Release: release}
	if state.Phase == PhaseRolled && state.From == current && state.To == current {
		plan.Action = ActionNone
		plan.Reason = fmt.Sprintf("installing %s again as the app bundle rolled back; the next release installs as the bundle", current)
		return plan
	}
	plan = whenToApply(plan, release, activity, state.WaitingSince, now)
	if plan.Action == ActionUpdateNow {
		plan.Reason = fmt.Sprintf("%s is installed as a bare binary; installing it again as the app bundle macOS keeps its permissions for (%s)", current, plan.Reason)
	}
	return plan
}

func whenToApply(plan Plan, release Release, activity Activity, waitedSince time.Time, now time.Time) Plan {
	switch {
	case release.Urgent:
		plan.Action, plan.Reason = ActionUpdateNow, "the release is marked urgent"
	case activity.Quiet():
		plan.Action, plan.Reason = ActionUpdateNow, "no session is working and nobody is attached"
	case !waitedSince.IsZero() && now.Sub(waitedSince) >= SafeWindowCap:
		plan.Action, plan.Reason = ActionUpdateNow, fmt.Sprintf("waited %s for a quiet moment", SafeWindowCap)
	case activity.Unknown:
		plan.Action, plan.Reason = ActionUpdate, "could not tell whether the host is in use; waiting for a quiet moment"
	default:
		plan.Action = ActionUpdate
		plan.Reason = fmt.Sprintf("%d session(s) working, %d client(s) attached; waiting for a quiet moment",
			activity.WorkingSessions, activity.AttachedClients)
	}
	return plan
}

// Phase is where a recorded update got to.
type Phase string

const (
	PhasePending Phase = "pending"
	PhaseHealthy Phase = "healthy"
	PhaseFailed  Phase = "failed"
	PhaseRolled  Phase = "rolled-back"
)

// RolledBackByHand is State.Error for a version a person put back
// (`runner update --rollback`), which nothing was wrong with.
const RolledBackByHand = "asked for"

// State is update.json: what the last update did, and how many times the new
// binary has tried to boot. It is the only thing standing between a bad
// release and a host that flaps forever.
type State struct {
	From      string    `json:"from"`
	To        string    `json:"to"`
	Phase     Phase     `json:"phase"`
	Attempts  int       `json:"attempts"`
	StartedAt time.Time `json:"startedAt"`
	ChangedAt time.Time `json:"changedAt"`
	Error     string    `json:"error,omitempty"`
	// WaitingSince is when a quiet moment was first waited for, so the cap
	// survives a restart instead of resetting with the process.
	WaitingSince time.Time `json:"waitingSince,omitempty"`
}

// ShouldRollBack reports a pending update that has burned its attempts: the
// new binary booted, did not reach the health gate, and booted again.
func (s State) ShouldRollBack(running string) bool {
	return s.Phase == PhasePending && s.To == running && s.From != "" && s.Attempts >= MaxAttempts
}

// rolledBackFrom reports that the last update was to version and was undone.
func (s State) rolledBackFrom(version string) bool {
	return s.Phase == PhaseRolled && s.To != "" && Compare(s.To, version) == 0
}

// Healthy returns the state marked good.
func (s State) Healthy(now time.Time) State {
	s.Phase, s.ChangedAt, s.Error = PhaseHealthy, now, ""
	return s
}

// Compare orders two versions the way a release train does: numeric segments
// compare numerically, a prerelease sorts before its release, and anything
// unparseable (`dev`, a git describe of an untagged build) sorts lowest, so a
// development binary is never treated as newer than a real release.
func Compare(a, b string) int {
	if a == b {
		return 0
	}
	aMain, aPre, aOK := split(a)
	bMain, bPre, bOK := split(b)
	switch {
	case !aOK && !bOK:
		return strings.Compare(a, b)
	case !aOK:
		return -1
	case !bOK:
		return 1
	}
	for i := 0; i < 3; i++ {
		if aMain[i] != bMain[i] {
			if aMain[i] < bMain[i] {
				return -1
			}
			return 1
		}
	}
	switch {
	case aPre == bPre:
		return 0
	case aPre == "":
		return 1 // 1.2.3 is newer than 1.2.3-beta.1
	case bPre == "":
		return -1
	default:
		return comparePrerelease(aPre, bPre)
	}
}

// comparePrerelease goes part by part, numbers as numbers: beta.10 is newer
// than beta.9.
func comparePrerelease(a, b string) int {
	return slices.CompareFunc(strings.Split(a, "."), strings.Split(b, "."), func(a, b string) int {
		aNumber, aErr := strconv.Atoi(a)
		bNumber, bErr := strconv.Atoi(b)
		switch {
		case aErr == nil && bErr == nil:
			return cmp.Compare(aNumber, bNumber)
		case aErr == nil:
			return -1
		case bErr == nil:
			return 1
		default:
			return strings.Compare(a, b)
		}
	})
}

func split(v string) (parts [3]int, prerelease string, ok bool) {
	v = strings.TrimPrefix(strings.TrimSpace(v), "v")
	if v == "" {
		return parts, "", false
	}
	main, pre, _ := strings.Cut(v, "-")
	fields := strings.Split(main, ".")
	if len(fields) != 3 {
		return parts, "", false
	}
	for i, f := range fields {
		n, err := strconv.Atoi(f)
		if err != nil || n < 0 {
			return parts, "", false
		}
		parts[i] = n
	}
	return parts, pre, true
}
