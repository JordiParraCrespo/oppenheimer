//go:build unix

package jobproc_test

import (
	"context"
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

func (c *commits) all() []string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]string(nil), c.made...)
}

type fixture struct {
	service *app.Service
	home    string
	repo    *commits
}

func newFixture(t *testing.T) fixture {
	t.Helper()
	workspace := t.TempDir()
	home := filepath.Join(workspace, domain.BotsDir, "juno")
	if err := os.MkdirAll(home, 0o700); err != nil {
		t.Fatal(err)
	}
	repo := &commits{}
	service := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, BotHomes: repo, BotState: t.TempDir(),
		BotJobs: jobproc.Processes{}, RunnerPath: "/usr/local/bin/runner",
	})
	t.Cleanup(func() {
		jobs, _ := service.Jobs("juno")
		for _, job := range jobs {
			_ = jobproc.Processes{}.End(job.PID, true)
		}
	})
	return fixture{service: service, home: home, repo: repo}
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
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		var found *domain.BotJobEnd
		f.service.SweepJobs(context.Background(), func(end domain.BotJobEnd) error {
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
	f.service.SweepJobs(context.Background(), func(domain.BotJobEnd) error { reported++; return nil })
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
