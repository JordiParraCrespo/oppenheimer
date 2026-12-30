// Package doctor says what is wrong with a host and how to put it right: a
// list of checks, each answering with findings that have a code of their own
// (docs: errors.md, "What `runner doctor` finds"). The daemon runs them for
// whoever asks it, and `runner doctor` runs those that need no daemon when
// none answers.
package doctor

import (
	"context"
	"fmt"
	"runtime/debug"
	"sync"
	"time"
)

// Status is how much a finding matters.
type Status string

const (
	// OK is a check with nothing to say against the host.
	OK Status = "ok"
	// Warn is something that will hurt, or did, while sessions still work.
	Warn Status = "warn"
	// Fail keeps the host from being used, or loses something.
	Fail Status = "fail"
)

// Finding is what one check has to say.
type Finding struct {
	// Check is what was looked at, in a word or two.
	Check  string `json:"check"`
	Status Status `json:"status"`
	// Code names the problem for good, whatever its words; empty when OK.
	Code string `json:"code,omitempty"`
	// Says is one sentence: the state when OK, the problem otherwise.
	Says string `json:"says"`
	// Fix is what to do about it.
	Fix string `json:"fix,omitempty"`
	// Since is when it began or happened, where that is known.
	Since *time.Time `json:"since,omitempty"`
}

// Report is the host as the checks found it.
type Report struct {
	// Version is the runner's that made the report.
	Version string    `json:"version"`
	At      time.Time `json:"at"`
	// Running says the report is the running runner's own; without it, the
	// checks only that one can make are missing.
	Running  bool      `json:"running"`
	Findings []Finding `json:"findings"`
}

// Worst is the status of the finding that matters most.
func (r Report) Worst() Status {
	worst := OK
	for _, finding := range r.Findings {
		switch finding.Status {
		case Fail:
			return Fail
		case Warn:
			worst = Warn
		case OK:
		}
	}
	return worst
}

// Check looks at one thing. It always has something to say: a check that
// passes is what tells a reader it was made.
type Check struct {
	Name string
	Look func(ctx context.Context) []Finding
}

// patience is how long one check may take: a report about a host that is not
// well must not hang on what is wrong with it.
const patience = 10 * time.Second

// Examine makes every check, side by side, and keeps their order.
func Examine(ctx context.Context, version string, running bool, checks []Check) Report {
	found := make([][]Finding, len(checks))
	var looking sync.WaitGroup
	for i, check := range checks {
		looking.Go(func() { found[i] = look(ctx, check) })
	}
	looking.Wait()
	report := Report{Version: version, At: time.Now().UTC(), Running: running, Findings: []Finding{}}
	for _, findings := range found {
		report.Findings = append(report.Findings, findings...)
	}
	return report
}

// look makes one check, and answers for it when it panics or takes too long.
func look(ctx context.Context, check Check) []Finding {
	ctx, cancel := context.WithTimeout(ctx, patience)
	defer cancel()
	answered := make(chan []Finding, 1)
	go func() {
		defer func() {
			if reason := recover(); reason != nil {
				answered <- []Finding{CheckBroken.finding(check.Name, "this could not be checked: %v at %s", reason, caller())}
			}
		}()
		answered <- check.Look(ctx)
	}()
	select {
	case findings := <-answered:
		return findings
	case <-ctx.Done():
		return []Finding{CheckBroken.finding(check.Name, "this could not be checked within %s", patience)}
	}
}

func caller() string { return firstLines(string(debug.Stack()), 12) }

func fine(check, format string, args ...any) Finding {
	return Finding{Check: check, Status: OK, Says: fmt.Sprintf(format, args...)}
}
