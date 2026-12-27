package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/doctor"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/atomicfile"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// DoctorOptions are `runner doctor`'s flags.
type DoctorOptions struct {
	JSON bool
	// Report is a file to write everything a bug report needs to.
	Report string
}

// Doctor says what is wrong with this host and what to do about it, and
// reports whether anything keeps it from being used.
func Doctor(ctx context.Context, version string, out io.Writer, opts DoctorOptions) (healthy bool, err error) {
	a, err := newForDoctor(version)
	if err != nil {
		return false, err
	}
	report := a.examine(ctx)
	healthy = report.Worst() != doctor.Fail
	if opts.JSON {
		encoder := json.NewEncoder(out)
		encoder.SetIndent("", "  ")
		err = encoder.Encode(report)
	} else {
		err = printReport(out, report)
	}
	if err != nil || opts.Report == "" {
		return healthy, err
	}
	if err := a.writeReport(ctx, opts.Report, report); err != nil {
		return healthy, err
	}
	if opts.JSON {
		return healthy, nil
	}
	_, err = fmt.Fprintf(out, "\nWrote %s. It names this machine's folders, accounts and sessions, and holds the end of the\nrunner's log: read it before you send it.\n", opts.Report)
	return healthy, err
}

// examine asks the running runner, which knows most, and looks by itself when
// it does not answer.
func (a *App) examine(ctx context.Context) doctor.Report {
	var report doctor.Report
	err := a.askRunning(ctx, "/v1/health", &report)
	if err == nil {
		return report
	}
	host := doctor.Host{Paths: a.Paths, Machine: a.Host, Service: a.Service, Identities: a.Identities, Updates: a.Recovery}
	var down doctor.Check
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		down = doctor.Stuck(askPatience)
	case a.daemonSocket().answers(ctx):
		// It answers, but not this: it is an older one, not a dead one.
		down = doctor.TooOld(a.Version)
	default:
		// What a start does first, for what would stop it. Before the other
		// checks: like any start, it sets aside a session's file that does not
		// read, which one of them tells.
		down = doctor.NotRunning(within(ctx, startPatience, func() error {
			_, err := New(a.Version)
			return err
		}))
	}
	return doctor.Examine(ctx, a.Version, false, append([]doctor.Check{down}, host.Checks()...))
}

// askPatience is how long the running runner has to answer the doctor: longer
// than each of its checks may take, and not for ever, since one that is stuck
// is what the doctor may be asked about.
const askPatience = 15 * time.Second

// startPatience is how long the doctor tries what a start does first, which
// waits for a folder's lock and for its disk with no limit of its own.
const startPatience = 10 * time.Second

// within is do's error, or that it did not end in time. do goes on by itself
// then, to the end of the process.
func within(ctx context.Context, limit time.Duration, do func() error) error {
	done := make(chan error, 1)
	go func() { done <- do() }()
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(limit):
		return fmt.Errorf("getting ready did not end within %s, waiting for a lock or for the disk", limit)
	}
}

func (a *App) askRunning(ctx context.Context, path string, out any) error {
	ctx, cancel := context.WithTimeout(ctx, askPatience)
	defer cancel()
	return a.daemonSocket().call(ctx, http.MethodGet, path, nil, out)
}

func printReport(out io.Writer, report doctor.Report) error {
	look := LookFor(out)
	look.Banner(out, " "+look.Dim(report.Version), "what is wrong with this host")
	tw := tabwriter.NewWriter(out, 0, 0, 2, ' ', 0)
	p := newPrinter(tw)
	problems := 0
	for _, finding := range report.Findings {
		if finding.Status == doctor.OK {
			p.printf("%s\t%s\n", finding.Check, look.State("ok", "ok")+"  "+finding.Says)
			continue
		}
		problems++
		p.printf("%s\t%s\n", finding.Check, look.State(string(finding.Status), finding.Code)+"  "+finding.Says+since(finding))
		p.printf("\t%s\n", look.Accent(finding.Fix))
	}
	if p.err != nil {
		return p.err
	}
	if err := tw.Flush(); err != nil {
		return err
	}
	summary := "Nothing is wrong."
	if problems > 0 {
		summary = fmt.Sprintf("%d to look at. Each code is explained at https://oppenheimer.dev/errors#what-runner-doctor-finds", problems)
	}
	_, err := fmt.Fprintf(out, "\n%s\n", summary)
	return err
}

func since(finding doctor.Finding) string {
	if finding.Since == nil {
		return ""
	}
	return " (since " + finding.Since.Local().Format("Mon 2 Jan 15:04") + ")"
}

// logTail is how much of each log goes into a report: a day or so of a busy
// host.
const logTail = 512 << 10

// writeReport puts what the doctor found, the ends of the logs, the crashes
// and what every goroutine is at into one readable file.
func (a *App) writeReport(ctx context.Context, path string, report doctor.Report) error {
	var file strings.Builder
	section := func(title, body string) {
		fmt.Fprintf(&file, "===== %s =====\n%s\n\n", title, strings.TrimRight(body, "\n"))
	}
	found, err := json.MarshalIndent(report, "", "  ")
	if err != nil {
		return err
	}
	section("runner doctor "+a.Version+", "+time.Now().UTC().Format(time.RFC3339), string(found))
	section("update.json", tail(filepath.Join(a.Paths.State(), "update.json")))
	// The night a bug happened in may be in the one before.
	if before := a.Paths.RunnerLog() + ".1"; exists(before) {
		section("runner.log.1", tail(before))
	}
	section("runner.log", tail(a.Paths.RunnerLog()))
	section("runner.err.log", tail(a.Paths.RunnerErrLog()))
	crashes, err := crash.Kept(a.Paths.Log())
	if err != nil {
		section("crashes", err.Error())
	}
	for _, c := range crashes {
		section(filepath.Base(c.Path), tail(c.Path))
	}
	var running struct {
		Goroutines string `json:"goroutines"`
	}
	if err := a.askRunning(ctx, "/v1/goroutines", &running); err != nil {
		running.Goroutines = detail(err)
	}
	section("goroutines", running.Goroutines)
	return atomicfile.Write(path, []byte(file.String()), 0o600)
}

// tail is the end of a file, or why there is none.
func tail(path string) string {
	file, err := os.Open(path) //nolint:gosec // a file of the runner's own home
	if errors.Is(err, fs.ErrNotExist) {
		return "(no such file)"
	}
	if err != nil {
		return err.Error()
	}
	defer file.Close() //nolint:errcheck // only read
	if info, err := file.Stat(); err == nil && info.Size() > logTail {
		if _, err := file.Seek(-logTail, io.SeekEnd); err != nil {
			return err.Error()
		}
	}
	end, err := io.ReadAll(io.LimitReader(file, logTail))
	if err != nil {
		return err.Error()
	}
	return string(end)
}

func exists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}
