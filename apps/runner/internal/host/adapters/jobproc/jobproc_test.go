//go:build unix

package jobproc_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/jobproc"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// Jobs run as real processes under /bin/sh (any POSIX shell; dash 0.5 and
// macOS's bash 3.2 both run the wrapper).

const bot = "5f0c6f3e-1111-4c5d-8e6f-70819203b4c5"

type commits struct {
	mu   sync.Mutex
	made []string
}

func (c *commits) Init(context.Context, string, string, string) error { return nil }

func (c *commits) Commit(_ context.Context, _, _, message string) (string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.made = append(c.made, message)
	return "c0ffee1", nil
}

func (*commits) Bundle(context.Context, string, string, string) error { return nil }

func (*commits) Restore(context.Context, string, string, string, string, string) error { return nil }
func (*commits) Contains(context.Context, string, string, string) (bool, error)        { return true, nil }

func (c *commits) all() []string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]string(nil), c.made...)
}

type fixture struct {
	service *app.Service
	home    string
	repo    *commits
	turns   *heldTurns
	state   string
}

type fullExec struct{}

func (fullExec) Load() (domain.ExecPolicy, error) {
	return domain.ExecPolicy{Mode: domain.ExecFull}, nil
}
func (fullExec) Save(domain.ExecPolicy) error { return nil }

// heldTurns is a bot's turn that keeps its home until hold is closed.
type heldTurns struct {
	started chan struct{}
	hold    chan struct{}
}

func (h *heldTurns) Run(_ context.Context, _ domain.BotTurnProcess, line func(string)) (domain.BotTurnEnd, error) {
	h.started <- struct{}{}
	<-h.hold
	line(`{"type":"result"}`)
	code := 0
	return domain.BotTurnEnd{ExitCode: &code}, nil
}

func newFixture(t *testing.T) fixture {
	t.Helper()
	workspace := t.TempDir()
	home := filepath.Join(workspace, domain.BotsDir, "juno")
	if err := os.MkdirAll(home, 0o700); err != nil {
		t.Fatal(err)
	}
	repo := &commits{}
	state := t.TempDir()
	turns := &heldTurns{started: make(chan struct{}, 1), hold: make(chan struct{})}
	service := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, BotHomes: repo, BotState: state,
		BotJobs: jobproc.Processes{}, RunnerPath: "/usr/local/bin/runner",
		ExecPolicies: fullExec{}, BotTurns: turns,
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
	})
	t.Cleanup(func() {
		jobs, _ := service.Jobs("juno")
		for _, job := range jobs {
			_ = jobproc.Processes{}.End(job.PID, true)
		}
	})
	return fixture{service: service, home: home, repo: repo, turns: turns, state: state}
}

func (f fixture) start(t *testing.T, name string, publish []string, command ...string) domain.BotJob {
	t.Helper()
	job, err := f.service.StartJob(context.Background(), domain.BotJobStart{
		Home: "juno", Bot: bot, Turn: "t-1", Name: name, Command: command, Publish: publish,
	})
	if err != nil {
		t.Fatal(err)
	}
	return job
}

// settle sweeps until the job is reported, and answers its end.
func (f fixture) settle(t *testing.T, id string) domain.BotJobEnd {
	t.Helper()
	deadline := time.Now().Add(30 * time.Second)
	for time.Now().Before(deadline) {
		var found *domain.BotJobEnd
		f.service.SweepJobs(context.Background(), "", func(end domain.BotJobEnd) error {
			if end.Job.ID == id {
				found = &end
			}
			return nil
		})
		if found != nil {
			return *found
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatalf("job %s never ended", id)
	return domain.BotJobEnd{}
}

func codeOf(err error) string {
	var p *problem.Error
	if errors.As(err, &p) {
		return p.Code
	}
	return ""
}

// What breaks this: a job whose output never reaches files/, a job's end
// with no commit of its own, or a wake that cannot say what it printed.
func TestASucceededJobPublishesWhatItNamedCommitsAndReportsOnce(t *testing.T) {
	f := newFixture(t)
	job := f.start(t, "export", []string{"files/reports/w50.csv"}, "sh", "-c",
		`mkdir -p "$OPPENHEIMER_JOB_OUT/files/reports" && echo "a,b" > "$OPPENHEIMER_JOB_OUT/files/reports/w50.csv" && echo "exported 1 row for $OPPENHEIMER_BOT"`)
	end := f.settle(t, job.ID)

	if end.Job.State != domain.BotJobSucceeded || end.Job.ExitCode == nil || *end.Job.ExitCode != 0 {
		t.Fatalf("job = %+v", end.Job)
	}
	if body, err := os.ReadFile(filepath.Join(f.home, "files", "reports", "w50.csv")); err != nil || string(body) != "a,b\n" {
		t.Errorf("published file: %q, %v", body, err)
	}
	if !strings.Contains(end.LogTail, "exported 1 row for juno") {
		t.Errorf("log tail = %q", end.LogTail)
	}
	if got := f.repo.all(); len(got) != 1 || got[0] != "job "+job.ID {
		t.Errorf("commits = %v", got)
	}
	if end.Backup == nil || end.Backup.Step != "job "+job.ID {
		t.Errorf("backup = %+v", end.Backup)
	}
	reported := 0
	f.service.SweepJobs(context.Background(), "", func(domain.BotJobEnd) error { reported++; return nil })
	if reported != 0 {
		t.Errorf("a reported job was reported again %d times", reported)
	}
}

// What breaks this: a failed job moving its half-written output into
// place, so a checkpoint in state/ moves past work that failed.
func TestAFailedJobPublishesNothing(t *testing.T) {
	f := newFixture(t)
	job := f.start(t, "sync", []string{"state/cursor.json"}, "sh", "-c",
		`mkdir -p "$OPPENHEIMER_JOB_OUT/state" && echo '{"last":9}' > "$OPPENHEIMER_JOB_OUT/state/cursor.json"; echo boom >&2; exit 3`)
	end := f.settle(t, job.ID)
	if end.Job.State != domain.BotJobFailed || end.Job.ExitCode == nil || *end.Job.ExitCode != 3 {
		t.Fatalf("job = %+v", end.Job)
	}
	if _, err := os.Stat(filepath.Join(f.home, "state", "cursor.json")); err == nil {
		t.Error("a failed job's checkpoint was published")
	}
	if !strings.Contains(end.LogTail, "boom") {
		t.Errorf("log tail = %q", end.LogTail)
	}
}

// What breaks this: a fifth job started past the cap, or a cancel that
// leaves the job's processes running.
func TestJobsAreCappedAndACancelEndsTheWholeGroup(t *testing.T) {
	f := newFixture(t)
	var first domain.BotJob
	for i := range domain.BotJobsRunningMax {
		job := f.start(t, "wait", nil, "sh", "-c", "sleep 30 & sleep 30")
		if i == 0 {
			first = job
		}
	}
	_, err := f.service.StartJob(context.Background(), domain.BotJobStart{Home: "juno", Bot: bot, Name: "one-more", Command: []string{"true"}})
	if codeOf(err) != domain.ErrBotJobLimit.Code {
		t.Fatalf("a job past the cap: %v, want ErrBotJobLimit", err)
	}
	if _, err := f.service.CancelJob("juno", first.ID); err != nil {
		t.Fatal(err)
	}
	end := f.settle(t, first.ID)
	if end.Job.State != domain.BotJobCancelled {
		t.Errorf("state = %s, want cancelled", end.Job.State)
	}
	if (jobproc.Processes{}).Alive(first.PID) {
		t.Error("the cancelled job's group is still running")
	}
}

// What breaks this: a job killed from outside (or by a reboot) taken for a
// success, or one that waits for an exit code that will never come.
func TestAJobWhoseProcessVanishedIsLost(t *testing.T) {
	f := newFixture(t)
	job := f.start(t, "long", []string{"files/out.txt"}, "sleep", "30")
	if err := (jobproc.Processes{}).End(job.PID, true); err != nil {
		t.Fatal(err)
	}
	end := f.settle(t, job.ID)
	if end.Job.State != domain.BotJobLost || end.Job.ExitCode != nil {
		t.Errorf("job = %+v, want lost without an exit code", end.Job)
	}
}

// What breaks this: a job's output folder swapped for a link, through which
// publishing would move a file from, or into, a place outside the home.
func TestPublishingNeverFollowsALinkOutOfTheHome(t *testing.T) {
	f := newFixture(t)
	outside := t.TempDir()
	if err := os.WriteFile(filepath.Join(outside, "secret"), []byte("s"), 0o600); err != nil {
		t.Fatal(err)
	}
	job := f.start(t, "sneaky", []string{"files/secret"}, "sh", "-c", `ln -s "$1" "$OPPENHEIMER_JOB_OUT/files"`, "sh", outside)
	end := f.settle(t, job.ID)
	if end.Job.State != domain.BotJobFailed || !strings.Contains(end.Job.Reason, "publish") {
		t.Errorf("job = %+v, want failed to publish", end.Job)
	}
	if _, err := os.Stat(filepath.Join(outside, "secret")); err != nil {
		t.Errorf("the file outside was moved: %v", err)
	}
	if _, err := os.Lstat(filepath.Join(f.home, "files", "secret")); err == nil {
		t.Error("a file from outside the home was published into it")
	}
}

// What breaks this: a job that ends while its bot's turn runs is looked at,
// the person cancels it, and once the turn ends the job is published and
// reported as succeeded from the copy read before the cancel.
func TestACancelThatComesWhileTheHomeIsBusyWinsOverTheJobsOwnEnd(t *testing.T) {
	f := newFixture(t)
	turnDone := make(chan error, 1)
	go func() {
		_, err := f.service.BotTurn(context.Background(), domain.BotTurnRequest{Home: "juno", Message: "hi", Model: "m"}, func(string) {})
		turnDone <- err
	}()
	<-f.turns.started
	job := f.start(t, "export", []string{"files/out.txt"}, "sh", "-c", `mkdir -p "$OPPENHEIMER_JOB_OUT/files" && echo done > "$OPPENHEIMER_JOB_OUT/files/out.txt"`)
	exitFile := waitForExit(t, f, job.ID)

	reported := 0
	f.service.SweepJobs(context.Background(), "", func(domain.BotJobEnd) error { reported++; return nil })
	if reported != 0 {
		t.Fatalf("a job's end was reported while its home was busy")
	}
	if _, err := f.service.CancelJob("juno", job.ID); err != nil {
		t.Fatal(err)
	}
	close(f.turns.hold)
	if err := <-turnDone; err != nil {
		t.Fatal(err)
	}
	end := f.settle(t, job.ID)
	if end.Job.State != domain.BotJobCancelled {
		t.Errorf("state = %s, want cancelled (exit file %s)", end.Job.State, exitFile)
	}
	if _, err := os.Stat(filepath.Join(f.home, "files", "out.txt")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("a cancelled job published: %v", err)
	}
}

// What breaks this: a cancel that ends the job's shell but leaves a child
// that ignores SIGTERM running past the cap and the 24 hours.
func TestACancelEndsAChildThatIgnoresTheSignal(t *testing.T) {
	f := newFixture(t)
	job := f.start(t, "stubborn", nil, "sh", "-c", `trap "" TERM; sleep 120 & wait`)
	time.Sleep(300 * time.Millisecond)
	if _, err := f.service.CancelJob("juno", job.ID); err != nil {
		t.Fatal(err)
	}
	end := f.settle(t, job.ID)
	if end.Job.State != domain.BotJobCancelled {
		t.Errorf("state = %s, want cancelled", end.Job.State)
	}
	if (jobproc.Processes{}).Alive(job.PID) {
		t.Errorf("the job's group is still running after its cancel")
	}
}

// waitForExit waits until the job's command has ended and its shell has
// written its code, and answers where.
func waitForExit(t *testing.T, f fixture, id string) string {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		matches, _ := filepath.Glob(filepath.Join(f.state, "juno", "jobs", id+".exit"))
		if len(matches) == 1 {
			return matches[0]
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatalf("job %s never wrote its exit code", id)
	return ""
}

// What breaks this: a bot writes straight to the path it named for
// publishing, `> "$OPPENHEIMER_JOB_OUT/files/reports/w50.csv"`, and its job
// fails because nothing made the folder (the live eval's first job did).
func TestAPublishedPathsFolderIsReadyUnderTheOutput(t *testing.T) {
	f := newFixture(t)
	job := f.start(t, "export", []string{"files/reports/w50.csv"}, "sh", "-c",
		`echo "a,b" > "$OPPENHEIMER_JOB_OUT/files/reports/w50.csv"`)
	end := f.settle(t, job.ID)
	if end.Job.State != domain.BotJobSucceeded {
		t.Fatalf("job = %+v", end.Job)
	}
	if body, err := os.ReadFile(filepath.Join(f.home, "files", "reports", "w50.csv")); err != nil || string(body) != "a,b\n" {
		t.Errorf("published file: %q, %v", body, err)
	}
}

// What breaks this: a job that names a folder and a file inside it, so the
// folder's move takes the file and the second move fails halfway, leaving
// the first published by a job reported failed.
func TestOverlappingPublishPathsAreRefusedBeforeTheJobStarts(t *testing.T) {
	f := newFixture(t)
	for _, publish := range [][]string{
		{"state/checkpoint.json", "files/report", "files/report/detail.txt"},
		{"files/out.txt", "files/out.txt"},
	} {
		_, err := f.service.StartJob(context.Background(), domain.BotJobStart{
			Home: "juno", Bot: bot, Name: "export", Command: []string{"true"}, Publish: publish,
		})
		if codeOf(err) != domain.ErrBotJobInvalid.Code {
			t.Errorf("publish %v: %v, want ErrBotJobInvalid", publish, err)
		}
	}
	if jobs, _ := f.service.Jobs("juno"); len(jobs) != 0 {
		t.Errorf("a refused job was started: %+v", jobs)
	}
}

// What breaks this: a second run of a job that publishes a folder merging
// into, or failing over, what the first run published, instead of
// replacing it whole.
func TestAPublishedFolderReplacesTheOneBeforeIt(t *testing.T) {
	f := newFixture(t)
	old := filepath.Join(f.home, "files", "report")
	if err := os.MkdirAll(old, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(old, "stale.txt"), []byte("old"), 0o600); err != nil {
		t.Fatal(err)
	}
	job := f.start(t, "report", []string{"files/report", "state/cursor.json"}, "sh", "-c",
		`mkdir -p "$OPPENHEIMER_JOB_OUT/files/report" && echo new > "$OPPENHEIMER_JOB_OUT/files/report/fresh.txt" && echo 9 > "$OPPENHEIMER_JOB_OUT/state/cursor.json"`)
	end := f.settle(t, job.ID)
	if end.Job.State != domain.BotJobSucceeded {
		t.Fatalf("job = %+v", end.Job)
	}
	if _, err := os.Stat(filepath.Join(old, "stale.txt")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the old folder's file survived: %v", err)
	}
	if body, err := os.ReadFile(filepath.Join(old, "fresh.txt")); err != nil || string(body) != "new\n" {
		t.Errorf("published folder: %q, %v", body, err)
	}
	if _, err := os.Stat(filepath.Join(f.home, domain.BotJobsDir, job.ID, ".replaced")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("what was replaced was left behind: %v", err)
	}
}

// endedAs sweeps once as an account, and answers the ends it was told.
func (f fixture) endedAs(account string) []domain.BotJobEnd {
	var ends []domain.BotJobEnd
	f.service.SweepJobs(context.Background(), account, func(end domain.BotJobEnd) error {
		ends = append(ends, end)
		return nil
	})
	return ends
}

// record makes the home's turns an account's, as one of its turns does.
func (f fixture) record(t *testing.T, account string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(f.state, "juno", "account"), []byte(account+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
}

// What breaks this: a job of an account unpaired while it runs, whose own
// watcher is gone, held to neither its cancel nor the 24 hours by the rest.
func TestAnotherAccountsWatcherHoldsAJobToItsLimitsAndLeavesItsEnd(t *testing.T) {
	f := newFixture(t)
	cancelled := f.start(t, "cancelled", nil, "sh", "-c", "trap '' TERM; while :; do sleep 0.1; done")
	overdue := f.start(t, "overdue", nil, "sleep", "60")
	running := f.start(t, "running", nil, "sleep", "60")
	f.record(t, "ada")
	if _, err := f.service.CancelJob("juno", cancelled.ID); err != nil {
		t.Fatal(err)
	}
	f.edit(t, overdue.ID, pastItsTime)

	if ends := f.endedAs("bob"); len(ends) != 0 {
		t.Fatalf("another account was told %d ends", len(ends))
	}
	if (jobproc.Processes{}).Alive(cancelled.PID) || (jobproc.Processes{}).Alive(overdue.PID) {
		t.Fatal("a job past its limits still runs")
	}
	if !(jobproc.Processes{}).Alive(running.PID) {
		t.Fatal("a job within its limits was ended")
	}
	states := map[string]domain.BotJobState{}
	for _, end := range f.endedAs("ada") {
		states[end.Job.ID] = end.Job.State
	}
	if len(states) != 2 || states[cancelled.ID] != domain.BotJobCancelled || states[overdue.ID] != domain.BotJobTimedOut {
		t.Fatalf("its own account was told %v", states)
	}
}

// What breaks this: a job that was running when the runner was updated, which
// names no account, never settled and its bot never woken.
func TestAJobThatNamesNoAccountIsToldToWhoeverLooks(t *testing.T) {
	f := newFixture(t)
	job := f.start(t, "old", nil, "true")
	deadline := time.Now().Add(10 * time.Second)
	for (jobproc.Processes{}).Alive(job.PID) && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if ends := f.endedAs("ada"); len(ends) != 1 {
		t.Fatalf("told %d ends", len(ends))
	}
	if ends := f.service.RecentJobEnds("ada", time.Now().Add(-time.Hour)); len(ends) != 1 {
		t.Fatalf("a new link is told %d ends again", len(ends))
	}
}

// What breaks this: another account's watcher killing a process that is not the
// job's to end: a child left by a job that exited, or after a reboot whatever
// has its old pid. A job that succeeded would then be told as timed out.
func TestAnotherAccountsWatcherLeavesWhatIsNoLongerTheJob(t *testing.T) {
	for name, c := range map[string]struct {
		edit  func(*domain.BotJob)
		state domain.BotJobState
	}{
		"exited, a child left behind": {func(*domain.BotJob) {}, domain.BotJobSucceeded},
		"of another boot":             {func(j *domain.BotJob) { j.Boot, j.Cancel = "another-boot", true }, domain.BotJobCancelled},
		"ended and not told yet": {func(j *domain.BotJob) {
			j.State, j.Cancel = domain.BotJobFailed, true
		}, domain.BotJobFailed},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			job := f.start(t, "job", nil, "sh", "-c", "sleep 30 >/dev/null 2>&1 & exit 0")
			f.record(t, "ada")
			waitForExit(t, f, job.ID)
			f.edit(t, job.ID, func(j *domain.BotJob) { pastItsTime(j); c.edit(j) })

			if ends := f.endedAs("bob"); len(ends) != 0 || !(jobproc.Processes{}).Alive(job.PID) {
				t.Fatalf("another account was told %d ends, or ended the process", len(ends))
			}
			if ends := f.endedAs("ada"); len(ends) != 1 || ends[0].Job.State != c.state {
				t.Fatalf("its own account was told %v", ends)
			}
		})
	}
}

func pastItsTime(job *domain.BotJob) {
	job.StartedAt = job.StartedAt.Add(-domain.BotJobMaxDuration - time.Minute)
}

// edit rewrites a job's file.
func (f fixture) edit(t *testing.T, id string, change func(*domain.BotJob)) {
	t.Helper()
	path := filepath.Join(f.state, "juno", "jobs", id+".json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var job domain.BotJob
	if err := json.Unmarshal(raw, &job); err != nil {
		t.Fatal(err)
	}
	change(&job)
	if raw, err = json.Marshal(job); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		t.Fatal(err)
	}
}
