package domain

import (
	"fmt"
	"net/http"
	"path"
	"regexp"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// A job is work a bot starts in its home that outlives the turn that started
// it (`runner bot job start`): the runner runs it, watches it, and at its
// end publishes what it named, commits `job <id>` and tells the control
// plane, which wakes the bot with the outcome.

var (
	ErrBotJobLimit    = problem.New("BOTTURN_008", http.StatusConflict, "The bot has as many jobs running as it may")
	ErrBotJobNotFound = problem.New("BOTTURN_009", http.StatusNotFound, "No such job")
	ErrBotJobInvalid  = problem.New("BOTTURN_010", http.StatusBadRequest, "The job cannot be started as asked")
)

const (
	// BotJobsRunningMax is how many jobs one bot has running at once.
	BotJobsRunningMax = 4
	// BotJobMaxDuration is how long a job runs before the runner ends it.
	BotJobMaxDuration = 24 * time.Hour
	// BotJobLogTailLines is how many of the log's last lines the wake carries.
	BotJobLogTailLines = 20
	// BotJobLogTailMax caps the tail, in bytes, whatever the lines' length.
	BotJobLogTailMax = 4_096
	// BotJobPublishMax is how many paths one job may publish.
	BotJobPublishMax = 20
	// BotJobsDir is where, under the home, a job writes while it runs.
	BotJobsDir = "scratch.noindex/jobs"
)

// BotJobState is where a job is.
type BotJobState string

const (
	BotJobRunning   BotJobState = "running"
	BotJobSucceeded BotJobState = "succeeded"
	BotJobFailed    BotJobState = "failed"
	BotJobCancelled BotJobState = "cancelled"
	// BotJobTimedOut ran past BotJobMaxDuration and was ended.
	BotJobTimedOut BotJobState = "timed_out"
	// BotJobLost was running when the host restarted, or its process went
	// without leaving an exit code: nothing is published.
	BotJobLost BotJobState = "lost"
)

// BotJob is one job, as the runner keeps it on its own side of the home.
type BotJob struct {
	ID   string `json:"id"`
	Home string `json:"home"`
	// Account is whose link its end is told on; empty is any account's,
	// for a job of a home where no turn has run since the runner records it.
	Account string `json:"account,omitempty"`
	// Bot is the bot's id as the control plane knows it.
	Bot     string   `json:"bot"`
	Name    string   `json:"name"`
	Command []string `json:"command"`
	// Publish are the paths, relative to the home, moved into place when the
	// job succeeds, from the same path under its output folder.
	Publish []string `json:"publish,omitempty"`
	// Turn is the turn that started it, so the wake lands in its conversation.
	Turn      string      `json:"turn,omitempty"`
	State     BotJobState `json:"state"`
	StartedAt time.Time   `json:"startedAt"`
	EndedAt   *time.Time  `json:"endedAt,omitempty"`
	ExitCode  *int        `json:"exitCode,omitempty"`
	// Reason says why a job ended other than by its own exit.
	Reason string `json:"reason,omitempty"`
	// PID is the job's process group leader; Boot is the host's boot it ran
	// in, so a pid reused after a reboot is never taken for the job.
	PID  int    `json:"pid"`
	Boot string `json:"boot"`
	// Cancel asks the watcher to end it.
	Cancel bool `json:"cancel,omitempty"`
	// Overdue says the watcher ended it for running past its time.
	Overdue bool `json:"overdue,omitempty"`
	// Reported is set once the control plane has been told of its end.
	Reported bool `json:"reported,omitempty"`
}

// PastItsTime says whether a job has run for longer than one may.
func (j BotJob) PastItsTime(now time.Time) bool { return now.Sub(j.StartedAt) > BotJobMaxDuration }

// For says whether the account's watcher settles the job and tells of its end;
// its limits are held by every account's.
func (j BotJob) For(account string) bool { return j.Account == "" || j.Account == account }

// Ended says whether the job is over.
func (j BotJob) Ended() bool { return j.State != BotJobRunning }

// BotJobStart is what `runner bot job start` asks for.
type BotJobStart struct {
	Home    string
	Bot     string
	Turn    string
	Name    string
	Command []string
	Publish []string
}

var botJobName = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,63}$`)

// Check refuses a start the runner would not run as asked, saying why.
func (s BotJobStart) Check() error {
	if err := CheckExecHome(s.Home); err != nil {
		return ErrBotJobInvalid.WithDetail("%v", err)
	}
	if !botJobName.MatchString(s.Name) {
		return ErrBotJobInvalid.WithDetail("the name %q is not 1-64 lowercase letters, digits, dots, dashes or underscores", s.Name)
	}
	if len(s.Command) == 0 || s.Command[0] == "" {
		return ErrBotJobInvalid.WithDetail("no command: give it after --")
	}
	for _, arg := range s.Command {
		if strings.ContainsRune(arg, 0) {
			return ErrBotJobInvalid.WithDetail("the command has a NUL byte")
		}
	}
	return CheckBotJobPublishSet(s.Publish)
}

// BotJobPublishPathMax is the longest path a job publishes, as the link carries it.
const BotJobPublishPathMax = 512

// CheckBotJobPublishSet checks every path a job publishes, and that none is
// named twice or lies inside another: publishing `files/report` moves the
// folder with `files/report/a.txt` in it, so the second move would find
// nothing and fail halfway.
func CheckBotJobPublishSet(paths []string) error {
	if len(paths) > BotJobPublishMax {
		return ErrBotJobInvalid.WithDetail("at most %d paths to publish", BotJobPublishMax)
	}
	for i, p := range paths {
		if err := CheckBotJobPublish(p); err != nil {
			return err
		}
		for _, other := range paths[:i] {
			if p == other || strings.HasPrefix(p, other+"/") || strings.HasPrefix(other, p+"/") {
				return ErrBotJobInvalid.WithDetail("%q and %q overlap: publish the folder or what is in it, not both", other, p)
			}
		}
	}
	return nil
}

// CheckBotJobPublish accepts a path under `files/` or `state/`, relative and
// clean, the only places a job's output is moved into.
func CheckBotJobPublish(p string) error {
	if len(p) > BotJobPublishPathMax {
		return ErrBotJobInvalid.WithDetail("a published path is at most %d bytes", BotJobPublishPathMax)
	}
	clean := path.Clean(p)
	if p == "" || clean != p || path.IsAbs(p) || strings.Contains(p, `\`) || strings.ContainsRune(p, 0) {
		return ErrBotJobInvalid.WithDetail("%q is not a clean relative path", p)
	}
	top, rest, _ := strings.Cut(clean, "/")
	if (top != "files" && top != "state") || rest == "" || strings.HasPrefix(rest, "..") {
		return ErrBotJobInvalid.WithDetail("%q is not under files/ or state/: a job publishes only there", p)
	}
	for _, part := range strings.Split(clean, "/") {
		if part == ".." {
			return ErrBotJobInvalid.WithDetail("%q leaves the home", p)
		}
	}
	return nil
}

// BotJobCommitMessage is the commit a job's end makes.
func BotJobCommitMessage(id string) string { return "job " + id }

// BotJobEnd is what the control plane is told when a job ends.
type BotJobEnd struct {
	Job     BotJob
	LogTail string
	// Published are the paths moved into place.
	Published []string
	// Backup is the home after the job's commit, nil when nothing changed.
	Backup *BotHomeBackup
}

// Duration is how long the job ran.
func (e BotJobEnd) Duration() time.Duration {
	if e.Job.EndedAt == nil {
		return 0
	}
	return e.Job.EndedAt.Sub(e.Job.StartedAt)
}

// String is the job as one line, for the log.
func (j BotJob) String() string {
	return fmt.Sprintf("job %s (%s) %s", j.ID, j.Name, j.State)
}
