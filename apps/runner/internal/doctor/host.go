package doctor

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"time"

	hostapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	svcapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/app"
	svcdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/domain"
	updapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/app"
	upddomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/atomicfile"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// recent is how long something that happened once (a crash, a damaged file) is
// worth telling.
const recent = 7 * 24 * time.Hour

// Host is what the checks any process can make look at.
type Host struct {
	Paths      layout.Paths
	Machine    *hostapp.Service
	Service    *svcapp.Service
	Identities *pairapp.Identities
	Updates    *updapp.Service
	// Account is whose report this is: with one, the other accounts paired
	// with the machine stay out of it. Empty is a person on the machine.
	Account string
	// Elsewhere reports whether a session is another account's; nil is that
	// none is.
	Elsewhere func(session string) bool
}

// Checks are the ones that need no running runner, in the order a person
// would put things right.
func (h Host) Checks() []Check {
	return []Check{
		{"machine", h.machine},
		{"service", h.service},
		{"pairing", h.pairing},
		{"runner folder", func(context.Context) []Finding { return []Finding{runnerFolder(h.Paths.State())} }},
		{"work folder", func(context.Context) []Finding { return []Finding{workFolder(h.Paths.Workspaces)} }},
		{"sessions on disk", func(context.Context) []Finding { return []Finding{h.damagedSessions(time.Now())} }},
		{"last update", h.update},
		{"crashes", func(context.Context) []Finding { return []Finding{crashes(h.Paths.Log(), time.Now())} }},
	}
}

func (h Host) machine(ctx context.Context) []Finding {
	facts, err := h.Machine.Collect(ctx)
	if err != nil {
		return []Finding{CheckBroken.finding("machine", "%s", words(err))}
	}
	return machine(facts)
}

func machine(facts hostdomain.Facts) []Finding {
	var found []Finding
	switch {
	case facts.Root:
		found = append(found, HostUnfit.finding("machine", "the runner runs as root, which it refuses to do"))
	case !facts.Platform.Supported():
		found = append(found, HostUnfit.finding("machine", "%s is not a system the runner supports", facts.Platform))
	default:
		found = append(found, fine("machine", "%s %s (%s)", facts.Platform, facts.OSVersion, facts.Arch))
	}

	if missing := facts.MissingRequired(); len(missing) > 0 {
		finding := ToolMissing.finding("tools", "%s not found, which every session needs", strings.Join(missing, " and "))
		if command := hostdomain.PackageInstallCommand(facts.Platform, missing); command != "" {
			finding.Fix = "Run `" + command + "`"
		}
		found = append(found, finding)
	} else {
		found = append(found, fine("tools", "git and tmux are here"))
	}

	var agents []string
	for _, tool := range facts.Tools {
		if tool.Found() && !tool.Required && tool.Name != hostdomain.ToolGH {
			agents = append(agents, tool.Name)
		}
	}
	if len(agents) == 0 {
		found = append(found, NoAgent.finding("agents", "no coding agent is installed, so a session has nobody to work in it"))
	} else {
		found = append(found, fine("agents", "%s", strings.Join(agents, ", ")))
	}

	// A size of zero is a disk that could not be read, which the work folder's
	// own check says.
	switch free := facts.DiskFreeBytes; {
	case facts.DiskTotalBytes == 0:
	case free < hostdomain.DiskFloor:
		found = append(found, DiskLow.finding("disk", "%s free where sessions live, under the %s a new one needs",
			hostdomain.HumanBytes(free), hostdomain.HumanBytes(hostdomain.DiskFloor)))
	default:
		found = append(found, fine("disk", "%s free", hostdomain.HumanBytes(free)))
	}
	return found
}

func (h Host) service(ctx context.Context) []Finding {
	status, err := h.Service.Status(ctx)
	if err != nil {
		return []Finding{NoService.finding("service", "%s", words(err))}
	}
	return service(status)
}

func service(status svcdomain.Status) []Finding {
	switch {
	case !status.Installed:
		return []Finding{NoService.finding("service", "the runner is not installed as a service, so nothing starts it again")}
	case !status.Running:
		return []Finding{ServiceStopped.finding("service", "the %s service is stopped (%s)", status.Kind, status.Detail)}
	case status.StopsAtLogout:
		return []Finding{StopsAtLogout.finding("service", "the runner stops when you log out of this machine: lingering is off")}
	}
	return []Finding{fine("service", "running under %s", status.Kind)}
}

func (h Host) pairing(context.Context) []Finding {
	accounts, err := h.Identities.Accounts()
	if err != nil {
		return []Finding{BadIdentity.finding("pairing", "%s", words(err))}
	}
	if len(accounts) == 0 {
		return []Finding{NotPaired.finding("pairing", "no account is paired with this machine")}
	}
	identities, err := h.Identities.All()
	if h.Account != "" {
		// What cannot be read is another's: this account's link is up.
		err = nil
		identities = slices.DeleteFunc(identities, func(i pairdomain.Identity) bool { return i.Account() != h.Account })
	}
	unpaired := Unpaired
	if slices.ContainsFunc(identities, func(i pairdomain.Identity) bool { return !i.Revoked() }) {
		// The host is of use to another account.
		unpaired.Status = Warn
	}
	var found []Finding
	for _, identity := range identities {
		if identity.Revoked() {
			found = append(found, unpaired.finding("pairing", "account %s was unpaired from the console", identity.Account()).at(*identity.RevokedAt))
			continue
		}
		found = append(found, fine("pairing", "account %s, with %s", identity.Account(), identity.ControlPlaneURL))
	}
	if err != nil {
		found = append(found, BadIdentity.finding("pairing", "%s", words(err)))
	}
	return found
}

// tryWrite writes a file in dir and takes it away: a folder's mode does not
// say what a mount or a full quota does. Its error names the folder, not the
// file.
func tryWrite(dir string) error {
	probe, err := os.CreateTemp(dir, ".oppenheimer-probe-*")
	if err == nil {
		_, err = probe.WriteString("probe")
		err = errors.Join(err, probe.Close(), os.Remove(probe.Name()))
	}
	if file := (*fs.PathError)(nil); errors.As(err, &file) {
		return fmt.Errorf("%s: %w", dir, file.Err)
	}
	return err
}

// shut is the problem of a folder that could not be written because of err: a
// full disk, whichever folder met it, or else p.
func (p Problem) shut(check, what string, err error) Finding {
	if errors.Is(err, syscall.ENOSPC) || errors.Is(err, syscall.EDQUOT) {
		return DiskLow.finding(check, "%s cannot be written, the disk or this user's share of it is full: %v", what, err)
	}
	return p.finding(check, "%s cannot be written: %v", what, err)
}

// runnerFolder is the one everything the runner remembers is in.
func runnerFolder(state string) Finding {
	if _, err := os.ReadDir(filepath.Join(state, "sessions")); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return HomeShut.finding("runner folder", "the sessions kept on disk cannot be read: %v", err)
	}
	if err := tryWrite(state); err != nil {
		return HomeShut.shut("runner folder", "the runner's own folder", err)
	}
	return fine("runner folder", "%s", filepath.Dir(state))
}

func workFolder(dir string) Finding {
	if _, err := os.Stat(dir); errors.Is(err, fs.ErrNotExist) {
		// A start makes it, in the closest folder above that is there.
		above := filepath.Dir(dir)
		for above != filepath.Dir(above) {
			if _, err := os.Stat(above); !errors.Is(err, fs.ErrNotExist) {
				break
			}
			above = filepath.Dir(above)
		}
		if err := tryWrite(above); err != nil {
			return WorkFolderShut.shut("work folder", "sessions' folder is not there and cannot be made, since the one above it", err)
		}
		return fine("work folder", "%s, made when the runner starts", dir)
	}
	if err := tryWrite(dir); err != nil {
		return WorkFolderShut.shut("work folder", "sessions' folder", err)
	}
	return fine("work folder", "%s", dir)
}

// damagedSessions counts the files a starting runner set aside of late
// (atomicfile.SetAside).
func (h Host) damagedSessions(now time.Time) Finding {
	state := h.Paths.State()
	var damaged []string
	var last time.Time
	for _, dir := range []string{state, filepath.Join(state, "sessions")} {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, entry := range entries {
			at, ok := atomicfile.SetAsideAt(entry.Name())
			if !ok || now.Sub(at) > recent {
				continue
			}
			session, _, _ := strings.Cut(entry.Name(), ".json")
			if h.Account != "" && dir == state || h.Elsewhere != nil && h.Elsewhere(session) {
				continue
			}
			damaged = append(damaged, entry.Name())
			if at.After(last) {
				last = at
			}
		}
	}
	if len(damaged) == 0 {
		return fine("sessions on disk", "none was set aside as damaged in the last week")
	}
	if h.Account != "" {
		// Whose a session nobody knows any more was is not known either.
		if len(damaged) == 1 {
			return SessionsDamaged.finding("sessions on disk", "a session's file on this machine could not be read and was set aside").at(last)
		}
		return SessionsDamaged.finding("sessions on disk", "%d sessions' files on this machine could not be read and were set aside", len(damaged)).at(last)
	}
	return SessionsDamaged.finding("sessions on disk", "a file could not be read and was set aside: %s", strings.Join(damaged, ", ")).at(last)
}

func (h Host) update(context.Context) []Finding {
	if h.Updates == nil {
		return []Finding{CheckBroken.finding("last update", "the runner's own folder cannot be used")}
	}
	state, err := h.Updates.State()
	if err != nil {
		return []Finding{CheckBroken.finding("last update", "%s", words(err))}
	}
	return []Finding{update(state)}
}

func update(state upddomain.State) Finding {
	switch state.Phase {
	case upddomain.PhaseFailed:
		return UpdateFailed.finding("last update", "the update to %s failed: %s", state.To, state.Error).at(state.ChangedAt)
	case upddomain.PhaseRolled:
		if state.Error == upddomain.RolledBackByHand {
			return fine("last update", "%s, put back by hand from %s", state.From, state.To).at(state.ChangedAt)
		}
		return UpdateRolledBack.finding("last update", "%s did not start here and %s is back: %s", state.To, state.From, state.Error).at(state.ChangedAt)
	case upddomain.PhasePending:
		return fine("last update", "%s is starting for the first time", state.To)
	case upddomain.PhaseHealthy:
		return fine("last update", "%s, from %s", state.To, state.From)
	}
	return fine("last update", "none yet")
}

func crashes(dir string, now time.Time) Finding {
	kept, err := crash.Kept(dir)
	if err != nil {
		return CheckBroken.finding("crashes", "%v", err)
	}
	of := 0
	for _, c := range kept {
		if now.Sub(c.At) <= recent {
			of++
		}
	}
	if of == 0 {
		return fine("crashes", "none in the last week")
	}
	times := "once"
	if of > 1 {
		times = "more than once"
	}
	return Crashed.finding("crashes", "the runner crashed %s in the last week, last with %q; see %s", times, kept[0].Reason, kept[0].Path).at(kept[0].At)
}

// words is err as a person reads it: a problem's detail, or its title.
func words(err error) string {
	var p *problem.Error
	if errors.As(err, &p) && p.Detail == "" {
		return p.Title
	}
	if p != nil {
		return p.Detail
	}
	return err.Error()
}
