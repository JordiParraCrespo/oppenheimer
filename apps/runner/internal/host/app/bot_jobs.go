package app

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/atomicfile"
)

// A bot's jobs (`runner bot job …`). Each is kept as a JSON file
// on the runner's side of its home (`~/.oppenheimer/bots/<home>/jobs/`), with
// its log and, once it ends, its exit code beside it. Each
// account's watcher (SweepJobs) settles the jobs of its own bots, so a job
// started before a restart is adopted once its account's link is up again, and
// one whose process went with a reboot is lost.

// jobEndGrace is how long a cancelled or overdue job has between the polite
// signal and the forced one.
const jobEndGrace = 10 * time.Second

func (s *Service) jobsDir(home string) string {
	return filepath.Join(s.botState, home, "jobs")
}

func (s *Service) homeDir(home string) string {
	return filepath.Join(s.workspace, domain.BotsDir, home)
}

// StartJob starts a bot's job and answers it at once, running.
func (s *Service) StartJob(_ context.Context, req domain.BotJobStart) (domain.BotJob, error) {
	if s.jobs == nil || s.botState == "" || s.workspace == "" {
		return domain.BotJob{}, domain.ErrBotJobInvalid.WithDetail("this runner runs no bots' jobs")
	}
	if err := req.Check(); err != nil {
		return domain.BotJob{}, err
	}
	dir := s.homeDir(req.Home)
	for _, path := range []string{filepath.Dir(dir), dir} {
		if info, err := os.Lstat(path); err != nil || !info.IsDir() {
			return domain.BotJob{}, domain.ErrBotHomeMissing
		}
	}

	s.jobsMu.Lock()
	defer s.jobsMu.Unlock()
	jobs, err := s.readJobs(req.Home)
	if err != nil {
		return domain.BotJob{}, err
	}
	running := 0
	for _, job := range jobs {
		if !job.Ended() {
			running++
		}
	}
	if running >= domain.BotJobsRunningMax {
		return domain.BotJob{}, domain.ErrBotJobLimit.WithDetail(
			"%d jobs are running; wait for one to end or cancel one with `opp job cancel <id>`", running)
	}

	id, err := newJobID()
	if err != nil {
		return domain.BotJob{}, err
	}
	if err := privateDir(s.jobsDir(req.Home)); err != nil {
		return domain.BotJob{}, err
	}
	out := filepath.Join(dir, domain.BotJobsDir, id)
	for _, path := range []string{filepath.Join(dir, "scratch.noindex"), filepath.Join(dir, domain.BotJobsDir), out} {
		if err := realFolder(path); err != nil {
			return domain.BotJob{}, domain.ErrBotTurnFolder.WithDetail("make %s: %v", path, err).WithCause(err)
		}
	}
	// Each path it publishes has its folder made under the output already,
	// so `> "$OPPENHEIMER_JOB_OUT/files/reports/x.csv"` works as written: a
	// bot's first job failed for want of the folder.
	for _, publish := range req.Publish {
		if parent := filepath.Dir(filepath.Join(out, filepath.FromSlash(publish))); parent != out {
			if err := makeRealDirs(out, parent); err != nil {
				return domain.BotJob{}, domain.ErrBotTurnFolder.WithDetail("make %s: %v", parent, err).WithCause(err)
			}
		}
	}
	job := domain.BotJob{
		ID: id, Home: req.Home, Account: s.homeAccount(req.Home), Bot: req.Bot, Name: req.Name, Command: req.Command,
		Publish: req.Publish, Turn: req.Turn, State: domain.BotJobRunning,
		StartedAt: s.now().UTC(), Boot: s.jobs.Boot(),
	}
	env := append(s.homeEnv(os.Environ(), dir, req.Home, req.Bot, req.Turn),
		"OPPENHEIMER_JOB="+id, "OPPENHEIMER_JOB_OUT="+out)
	pid, err := s.jobs.Start(req.Command, dir, env, s.jobLog(req.Home, id), s.jobExit(req.Home, id))
	if err != nil {
		_ = os.Remove(out)
		return domain.BotJob{}, domain.ErrBotJobInvalid.WithDetail("start %s: %v", req.Command[0], err).WithCause(err)
	}
	job.PID = pid
	if err := s.saveJob(job); err != nil {
		_ = s.jobs.End(pid, true)
		return domain.BotJob{}, err
	}
	return job, nil
}

// homeAccountFile is where the runner's side of a home names the account whose
// turn last ran in it. On disk, so a job started after a restart still has one.
func (s *Service) homeAccountFile(home string) string {
	return filepath.Join(s.botState, home, "account")
}

// homeAccount is that account, or empty when no turn has said.
func (s *Service) homeAccount(home string) string {
	data, err := os.ReadFile(s.homeAccountFile(home))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}

// keepHomeAccount records whose turn runs in the home, before it can start a job.
func (s *Service) keepHomeAccount(home, account string) error {
	if s.botState == "" || account == "" || s.homeAccount(home) == account {
		return nil
	}
	if err := privateDir(filepath.Join(s.botState, home)); err != nil {
		return err
	}
	return atomicfile.Write(s.homeAccountFile(home), []byte(account+"\n"), 0o600)
}

// Jobs lists a bot's jobs, newest first.
func (s *Service) Jobs(home string) ([]domain.BotJob, error) {
	if err := domain.CheckExecHome(home); err != nil {
		return nil, domain.ErrBotJobInvalid.WithDetail("%v", err)
	}
	jobs, err := s.readJobs(home)
	if err != nil {
		return nil, err
	}
	slices.SortFunc(jobs, func(a, b domain.BotJob) int { return b.StartedAt.Compare(a.StartedAt) })
	return jobs, nil
}

// Job is one of a bot's jobs.
func (s *Service) Job(home, id string) (domain.BotJob, error) {
	if err := domain.CheckExecHome(home); err != nil {
		return domain.BotJob{}, domain.ErrBotJobInvalid.WithDetail("%v", err)
	}
	if !jobIDValid(id) {
		return domain.BotJob{}, domain.ErrBotJobNotFound
	}
	return s.readJob(home, id)
}

// JobLog is the end of a job's log, at most max bytes.
func (s *Service) JobLog(home, id string, max int64) (string, error) {
	if _, err := s.Job(home, id); err != nil {
		return "", err
	}
	return tailFile(s.jobLog(home, id), max)
}

// CancelJob ends a running job; the watcher publishes nothing and reports it
// cancelled. A job already over is answered as it is.
func (s *Service) CancelJob(home, id string) (domain.BotJob, error) {
	s.jobsMu.Lock()
	defer s.jobsMu.Unlock()
	job, err := s.Job(home, id)
	if err != nil || job.Ended() {
		return job, err
	}
	job.Cancel = true
	if err := s.saveJob(job); err != nil {
		return job, err
	}
	if s.sameBoot(job) && s.jobs.Alive(job.PID) {
		_ = s.jobs.End(job.PID, false)
	}
	return job, nil
}

// SweepJobs looks at the running jobs of an account's bots once, ends the ones past their
// time, and finishes the ones that ended: it publishes, commits and answers
// each with its end, which report hands the control plane. A job whose report
// fails is answered again on the next sweep. Another account's job is only held
// to its limits: its own account publishes it and tells its end.
func (s *Service) SweepJobs(ctx context.Context, account string, report func(domain.BotJobEnd) error) {
	if s.jobs == nil || s.botState == "" {
		return
	}
	homes, err := os.ReadDir(s.botState)
	if err != nil {
		return
	}
	for _, entry := range homes {
		home := entry.Name()
		if !entry.IsDir() || domain.CheckExecHome(home) != nil {
			continue
		}
		jobs, err := s.readJobs(home)
		if err != nil {
			continue
		}
		for _, job := range jobs {
			if ctx.Err() != nil {
				return
			}
			if job.Reported {
				continue
			}
			if !job.For(account) {
				s.holdToLimits(job)
				continue
			}
			end, ok := s.settleJob(ctx, job)
			if !ok {
				continue
			}
			if report(end) == nil {
				end.Job.Reported = true
				s.jobsMu.Lock()
				_ = s.saveJob(end.Job)
				s.jobsMu.Unlock()
			}
		}
	}
}

// settleJob answers a job's end once it has ended, ending it first when it
// was cancelled or ran out of time; false while it still runs, or while its
// home is busy (the next sweep tries again, and other homes are not held up).
// It only looks and ends processes: which end the job gets is decideEnd's.
func (s *Service) settleJob(ctx context.Context, job domain.BotJob) (domain.BotJobEnd, bool) {
	if job.Ended() {
		return s.endOf(job, nil), true
	}
	// The group first, then the code: the shell writes the code as its last
	// act, so a group gone with no code is truly gone without one.
	alive := s.sameBoot(job) && s.jobs.Alive(job.PID)
	code, exited := s.readExit(job.Home, job.ID)
	switch {
	case exited:
		// Final, whatever holds the group now: a cancelled job's leftovers
		// are ended, anything else's are its own business.
		if alive && job.Cancel {
			s.endProcess(job)
		}
		return s.finishJob(ctx, job, &code)
	case !alive:
		// Gone without a code: ended by the watcher, or a reboot or a kill
		// from outside, when nothing it wrote is trusted.
		return s.finishJob(ctx, job, nil)
	case job.Cancel:
		s.endProcess(job)
		return s.finishJob(ctx, job, nil)
	case job.PastItsTime(s.now()):
		if !s.markOverdue(job) {
			return domain.BotJobEnd{}, false
		}
		s.endProcess(job)
		return s.finishJob(ctx, job, nil)
	default:
		return domain.BotJobEnd{}, false
	}
}

// holdToLimits ends another account's job that was cancelled or ran out of time,
// and nothing more. Its own watcher may be gone, with an account unpaired or a
// link not up yet, and the machine still must not run it for ever.
func (s *Service) holdToLimits(job domain.BotJob) {
	if job.Ended() || !s.sameBoot(job) || !s.jobs.Alive(job.PID) {
		return
	}
	// One that has exited already has its end, and what it left running is its
	// own business unless it was cancelled, as in settleJob.
	_, exited := s.readExit(job.Home, job.ID)
	if job.Cancel || !exited && job.PastItsTime(s.now()) && s.markOverdue(job) {
		s.endProcess(job)
	}
}

// markOverdue saves that a job ran out of time. Before it is ended, so a sweep
// that finds it gone says why.
func (s *Service) markOverdue(job domain.BotJob) bool {
	s.jobsMu.Lock()
	defer s.jobsMu.Unlock()
	fresh, err := s.Job(job.Home, job.ID)
	if err != nil {
		return false
	}
	if fresh.Ended() {
		return true
	}
	fresh.Overdue = true
	return s.saveJob(fresh) == nil
}

// decideEnd is the one place a job's end is chosen, from the job as last
// saved and its exit code (nil when it left none): running past its time
// wins, then a cancel (nothing it made is published), then its own exit, and
// a job gone without a code is lost.
func decideEnd(job domain.BotJob, code *int) (domain.BotJobState, string) {
	switch {
	case job.Overdue:
		return domain.BotJobTimedOut, fmt.Sprintf("it ran past %s", domain.BotJobMaxDuration)
	case job.Cancel:
		return domain.BotJobCancelled, "cancelled"
	case code == nil:
		return domain.BotJobLost, "its process ended without an exit code (a restart of the host?)"
	case *code == 0:
		return domain.BotJobSucceeded, ""
	default:
		return domain.BotJobFailed, ""
	}
}

// endProcess ends a job's process group: politely, then for good.
func (s *Service) endProcess(job domain.BotJob) {
	_ = s.jobs.End(job.PID, false)
	deadline := time.Now().Add(jobEndGrace)
	for s.jobs.Alive(job.PID) && time.Now().Before(deadline) {
		time.Sleep(200 * time.Millisecond)
	}
	if s.jobs.Alive(job.PID) {
		_ = s.jobs.End(job.PID, true)
		// Killed is not yet gone: wait for the group to be reaped, briefly.
		for gone := time.Now().Add(2 * time.Second); s.jobs.Alive(job.PID) && time.Now().Before(gone); {
			time.Sleep(50 * time.Millisecond)
		}
	}
}

// finishJob is a job's end as a step in the bot's queue: with the home to
// itself (a busy home is tried on the next sweep), it reads the job again,
// decides its end, moves what a successful job named into place and records
// the end, all under jobsMu, so a cancel lands either before (and wins) or
// after (and finds the job over); then it commits `job <id>`.
func (s *Service) finishJob(ctx context.Context, seen domain.BotJob, code *int) (domain.BotJobEnd, bool) {
	if !s.claimTurn(seen.Home) {
		return domain.BotJobEnd{}, false
	}
	defer s.releaseTurn(seen.Home)
	s.jobsMu.Lock()
	job, err := s.Job(seen.Home, seen.ID)
	if err != nil {
		s.jobsMu.Unlock()
		return domain.BotJobEnd{}, false
	}
	if job.Ended() {
		s.jobsMu.Unlock()
		return s.endOf(job, nil), true
	}
	state, reason := decideEnd(job, code)
	ended := s.now().UTC()
	job.State, job.ExitCode, job.EndedAt, job.Reason = state, code, &ended, reason
	dir := s.homeDir(job.Home)
	var published []string
	var replaced func()
	if state == domain.BotJobSucceeded {
		published, replaced, err = publishJob(dir, job)
		if err != nil {
			// What it made cannot be put in place: the job did not do what it
			// promised, so it is a failure and nothing of it is published.
			job.State, job.Reason = domain.BotJobFailed, "publish: "+err.Error()
		}
	}
	err = s.saveJob(job)
	s.jobsMu.Unlock()
	if replaced != nil {
		replaced()
	}
	if err != nil {
		return domain.BotJobEnd{}, false
	}
	var backup *domain.BotHomeBackup
	if s.homeRepo != nil && isRealDir(dir) {
		commitCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), homeCommitWait)
		commit, err := s.homeRepo.Commit(commitCtx, s.homeGitDir(job.Home), dir, domain.BotJobCommitMessage(job.ID))
		cancel()
		if err == nil && commit != "" {
			backup = homeBackup(dir, job.Bot, commit, domain.BotJobCommitMessage(job.ID))
			s.keepHome(job.Home)
		}
	}
	return s.endOf(job, backup, published...), true
}

// RecentJobEnds are the ends of an account's jobs that ended since a time and were
// told: a new link tells them again, since a frame queued on the link before it
// dropped may never have left. The control plane wakes a bot once a job.
func (s *Service) RecentJobEnds(account string, since time.Time) []domain.BotJobEnd {
	if s.jobs == nil || s.botState == "" {
		return nil
	}
	homes, err := os.ReadDir(s.botState)
	if err != nil {
		return nil
	}
	var ends []domain.BotJobEnd
	for _, entry := range homes {
		if !entry.IsDir() || domain.CheckExecHome(entry.Name()) != nil {
			continue
		}
		jobs, _ := s.readJobs(entry.Name())
		for _, job := range jobs {
			if job.For(account) && job.Reported && job.EndedAt != nil && job.EndedAt.After(since) {
				ends = append(ends, s.endOf(job, nil))
			}
		}
	}
	return ends
}

func (s *Service) endOf(job domain.BotJob, backup *domain.BotHomeBackup, published ...string) domain.BotJobEnd {
	tail, _ := tailFile(s.jobLog(job.Home, job.ID), domain.BotJobLogTailMax)
	lines := strings.Split(strings.TrimRight(tail, "\n"), "\n")
	if len(lines) > domain.BotJobLogTailLines {
		lines = lines[len(lines)-domain.BotJobLogTailLines:]
	}
	if published == nil && job.State == domain.BotJobSucceeded {
		published = job.Publish
	}
	return domain.BotJobEnd{Job: job, LogTail: strings.Join(lines, "\n"), Published: published, Backup: backup}
}

// publishJob moves each path the job named from its output folder into the
// home, all or none: what each move replaces is set aside under the output
// first, and a move that fails puts every earlier one back. Every source and
// every destination's folders are checked to be real folders inside the home
// first, so a link the job or a turn planted never carries a file out of it.
// On success it also answers a func that deletes what was replaced.
func publishJob(dir string, job domain.BotJob) ([]string, func(), error) {
	out := filepath.Join(dir, domain.BotJobsDir, job.ID)
	if !isRealDir(out) {
		return nil, nil, fmt.Errorf("its output folder is not a folder")
	}
	if err := domain.CheckBotJobPublishSet(job.Publish); err != nil {
		return nil, nil, err
	}
	type move struct{ from, to, aside, path string }
	moves := make([]move, 0, len(job.Publish))
	for i, path := range job.Publish {
		from := filepath.Join(out, filepath.FromSlash(path))
		if err := underRealDirs(out, filepath.Dir(from)); err != nil {
			return nil, nil, fmt.Errorf("%s: %w", path, err)
		}
		info, err := os.Lstat(from)
		if err != nil {
			return nil, nil, fmt.Errorf("%s was not made: write it under $OPPENHEIMER_JOB_OUT/%s", path, path)
		}
		if info.Mode()&fs.ModeSymlink != 0 {
			return nil, nil, fmt.Errorf("%s is a link", path)
		}
		moves = append(moves, move{
			from: from, to: filepath.Join(dir, filepath.FromSlash(path)), path: path,
			aside: filepath.Join(out, ".replaced", strconv.Itoa(i)),
		})
	}
	if len(moves) > 0 {
		if err := makeRealDirs(out, filepath.Join(out, ".replaced")); err != nil {
			return nil, nil, err
		}
	}
	done := make([]move, 0, len(moves))
	asideOf := map[string]bool{}
	undo := func() {
		for i := len(done) - 1; i >= 0; i-- {
			m := done[i]
			_ = os.Rename(m.to, m.from)
			if asideOf[m.aside] {
				_ = os.Rename(m.aside, m.to)
			}
		}
	}
	for _, m := range moves {
		if err := makeRealDirs(dir, filepath.Dir(m.to)); err != nil {
			undo()
			return nil, nil, fmt.Errorf("%s: %w", m.path, err)
		}
		if _, err := os.Lstat(m.to); err == nil {
			if err := os.Rename(m.to, m.aside); err != nil {
				undo()
				return nil, nil, fmt.Errorf("%s: %w", m.path, err)
			}
			asideOf[m.aside] = true
		}
		if err := os.Rename(m.from, m.to); err != nil {
			if asideOf[m.aside] {
				_ = os.Rename(m.aside, m.to)
			}
			undo()
			return nil, nil, fmt.Errorf("%s: %w", m.path, err)
		}
		done = append(done, m)
	}
	published := make([]string, 0, len(done))
	for _, m := range done {
		published = append(published, m.path)
	}
	return published, func() { _ = os.RemoveAll(filepath.Join(out, ".replaced")) }, nil
}

// underRealDirs checks that every folder from root down to path exists and is
// a real folder.
func underRealDirs(root, path string) error {
	rel, err := filepath.Rel(root, path)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return fmt.Errorf("outside %s", root)
	}
	current := root
	if !isRealDir(current) {
		return fmt.Errorf("%s is not a folder", current)
	}
	if rel == "." {
		return nil
	}
	for _, part := range strings.Split(rel, string(filepath.Separator)) {
		current = filepath.Join(current, part)
		if !isRealDir(current) {
			return fmt.Errorf("%s is not a folder of its own", current)
		}
	}
	return nil
}

// makeRealDirs makes the folders from root down to path, replacing a link or
// a file in the way, as realFolder does for one.
func makeRealDirs(root, path string) error {
	rel, err := filepath.Rel(root, path)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return fmt.Errorf("outside %s", root)
	}
	if rel == "." {
		return nil
	}
	current := root
	for _, part := range strings.Split(rel, string(filepath.Separator)) {
		current = filepath.Join(current, part)
		if err := realFolder(current); err != nil {
			return err
		}
	}
	return nil
}

func isRealDir(path string) bool {
	info, err := os.Lstat(path)
	return err == nil && info.IsDir()
}

func (s *Service) sameBoot(job domain.BotJob) bool {
	boot := s.jobs.Boot()
	return job.Boot == "" || boot == "" || job.Boot == boot
}

func (s *Service) jobFile(home, id string) string {
	return filepath.Join(s.jobsDir(home), id+".json")
}

func (s *Service) jobLog(home, id string) string {
	return filepath.Join(s.jobsDir(home), id+".log")
}

func (s *Service) jobExit(home, id string) string {
	return filepath.Join(s.jobsDir(home), id+".exit")
}

func (s *Service) readExit(home, id string) (int, bool) {
	data, err := os.ReadFile(s.jobExit(home, id))
	if err != nil {
		return 0, false
	}
	code, err := strconv.Atoi(strings.TrimSpace(string(data)))
	if err != nil {
		return 0, false
	}
	return code, true
}

func (s *Service) readJobs(home string) ([]domain.BotJob, error) {
	entries, err := os.ReadDir(s.jobsDir(home))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	jobs := make([]domain.BotJob, 0, len(entries))
	for _, entry := range entries {
		id, ok := strings.CutSuffix(entry.Name(), ".json")
		if !ok || !jobIDValid(id) {
			continue
		}
		job, err := s.readJob(home, id)
		if err == nil {
			jobs = append(jobs, job)
		}
	}
	return jobs, nil
}

func (s *Service) readJob(home, id string) (domain.BotJob, error) {
	data, err := os.ReadFile(s.jobFile(home, id))
	if errors.Is(err, fs.ErrNotExist) {
		return domain.BotJob{}, domain.ErrBotJobNotFound
	}
	if err != nil {
		return domain.BotJob{}, err
	}
	var job domain.BotJob
	if err := json.Unmarshal(data, &job); err != nil {
		return domain.BotJob{}, fmt.Errorf("read job %s: %w", id, err)
	}
	// One an older runner started names no account; its home may by now.
	if job.Account == "" {
		job.Account = s.homeAccount(home)
	}
	return job, nil
}

// saveJob writes the job's file atomically; callers hold jobsMu.
func (s *Service) saveJob(job domain.BotJob) error {
	data, err := json.MarshalIndent(job, "", "  ")
	if err != nil {
		return err
	}
	return atomicfile.Write(s.jobFile(job.Home, job.ID), data, 0o600)
}

func privateDir(path string) error {
	if err := os.MkdirAll(path, 0o700); err != nil {
		return err
	}
	return os.Chmod(path, 0o700) //nolint:gosec // a folder: 0700 is the private mode
}

// tailFile is the last max bytes of a file, from the start of a line.
func tailFile(path string, max int64) (string, error) {
	file, err := os.Open(path) //nolint:gosec // a job's log, under the runner's own state
	if errors.Is(err, fs.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	defer func() { _ = file.Close() }()
	info, err := file.Stat()
	if err != nil {
		return "", err
	}
	start := max64(0, info.Size()-max)
	buf := make([]byte, info.Size()-start)
	if _, err := file.ReadAt(buf, start); err != nil && !errors.Is(err, io.EOF) {
		return "", err
	}
	if start > 0 {
		if i := strings.IndexByte(string(buf), '\n'); i >= 0 {
			buf = buf[i+1:]
		}
	}
	return strings.ToValidUTF8(string(buf), "�"), nil
}

func max64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}

func newJobID() (string, error) {
	b := make([]byte, 6)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return "j" + hex.EncodeToString(b), nil
}

func jobIDValid(id string) bool {
	if len(id) != 13 || id[0] != 'j' {
		return false
	}
	_, err := hex.DecodeString(id[1:])
	return err == nil
}
