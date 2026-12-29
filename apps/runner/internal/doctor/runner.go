package doctor

import (
	"context"
	"time"
)

// Link is how one account's link to the control plane stands.
type Link struct {
	Account string
	Up      bool
	// Since is when it came up or went down.
	Since time.Time
	// Error is why it is down, as the last try ended.
	Error string
}

// steady is how long a link may be down before it is a fault and not a passing
// drop: a control plane that restarts takes less.
const steady = time.Minute

// Runner is what only the running runner knows.
type Runner struct {
	Version string
	Started time.Time
	// Installed is the version its service would start.
	Installed func() string
	Links     func() []Link
	// Saves is since when the sessions have not been written to disk, and why;
	// a nil error is that they have.
	Saves func() (since time.Time, err error)
}

// Checks are the ones the running runner makes of itself.
func (r Runner) Checks() []Check {
	return []Check{
		{"runner", func(context.Context) []Finding { return []Finding{r.running()} }},
		{"link", func(context.Context) []Finding { return links(r.Links(), time.Now()) }},
		{"saving sessions", func(context.Context) []Finding { return []Finding{r.saving()} }},
	}
}

func (r Runner) running() Finding {
	if installed := r.Installed(); installed != "" && installed != r.Version {
		return RunnerOutdated.finding("runner", "%s is running while %s is installed", r.Version, installed).at(r.Started)
	}
	return fine("runner", "%s is running", r.Version).at(r.Started)
}

func links(all []Link, now time.Time) []Finding {
	var found []Finding
	for _, link := range all {
		switch down := now.Sub(link.Since); {
		case link.Up:
			found = append(found, fine("link", "account %s is connected", link.Account).at(link.Since))
		case down < steady:
			found = append(found, LinkUnsteady.finding("link", "account %s is connecting: %s", link.Account, reason(link)).at(link.Since))
		default:
			found = append(found, LinkDown.finding("link", "account %s cannot connect: %s", link.Account, reason(link)).at(link.Since))
		}
	}
	return found
}

func reason(link Link) string {
	if link.Error == "" {
		return "the first try has not ended"
	}
	return link.Error
}

func (r Runner) saving() Finding {
	since, err := r.Saves()
	if err != nil {
		return SavesFail.finding("saving sessions", "what changes in the sessions is not reaching the disk: %v", err).at(since)
	}
	return fine("saving sessions", "every change is on disk")
}

// NotRunning is in the place of the runner's own checks when none answers;
// blocked is why one could not start here, nil when nothing was seen to stop it.
func NotRunning(blocked error) Check {
	return Check{"runner", func(context.Context) []Finding {
		if blocked != nil {
			return []Finding{CannotStart.finding("runner", "no runner is running, and one cannot start here: %s", words(blocked))}
		}
		return []Finding{RunnerDown.finding("runner", "no runner is running on this host")}
	}}
}

// HomeHung is all there is to say when the runner's own folder does not answer,
// as on a network disk that is gone: every other check needs it.
func HomeHung(waited time.Duration) Check {
	return Check{"runner folder", func(context.Context) []Finding {
		return []Finding{HomeShut.finding("runner folder", "the runner's own folder did not answer within %s; the disk it is on may be gone", waited)}
	}}
}

// Stuck is in their place when one is there and gives no answer.
func Stuck(waited time.Duration) Check {
	return Check{"runner", func(context.Context) []Finding {
		return []Finding{RunnerStuck.finding("runner", "a runner is there, and did not answer within %s", waited)}
	}}
}

// TooOld is in their place when the one running is older than this command.
func TooOld(installed string) Check {
	return Check{"runner", func(context.Context) []Finding {
		return []Finding{RunnerOutdated.finding("runner", "the runner that is running is older than this command, which is %s", installed)}
	}}
}
