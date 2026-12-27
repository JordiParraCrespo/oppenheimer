package cli

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"syscall"
	"text/tabwriter"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/config"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/localapi"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/filelock"
)

// CreateSessionOptions are `runner sessions create`'s flags.
type CreateSessionOptions struct {
	Repo   string
	Remote string
	Base   string
	Branch string
	Name   string
	Agent  string
	// Existing checks out Branch instead of cutting a new one from Base.
	Existing bool
	// Account is the paired account the session is for; empty is the
	// first paired.
	Account string
}

// CreateSession opens a session: worktree, tmux session, agent in window 0. A
// session made here has no control plane ids, so its folder and its store sit
// under the work folder's `local/local/` (domain.LocalTenant).
func (a *App) CreateSession(ctx context.Context, out io.Writer, opts CreateSessionOptions) error {
	account, err := a.sessionAccount(opts.Account)
	if err != nil {
		return err
	}
	return a.changeSessions(ctx, func(daemon Delegation) error {
		var session sessionsdomain.Session
		if err := daemon.call(ctx, http.MethodPost, "/v1/sessions", localapi.CreateRequest{
			Repo: opts.Repo, Remote: opts.Remote, Base: opts.Base, Branch: opts.Branch,
			Existing: opts.Existing, Name: opts.Name, Agent: opts.Agent, Account: account, Shell: shellGit(),
		}, &session); err != nil {
			return err
		}
		return printCreated(out, session)
	}, func() error {
		session, err := a.Sessions.Create(ctx, sessionsapp.CreateInput{
			Repo: opts.Repo, Remote: opts.Remote, BaseBranch: opts.Base, Branch: opts.Branch,
			Existing: opts.Existing, Name: opts.Name, Agent: sessionsdomain.Agent(opts.Agent),
			Owner: account,
		})
		if err != nil {
			return err
		}
		err = printCreated(out, session)
		// The next create's worktree is being checked out now; a process that
		// exits under it leaves half a spare for the next one to throw away.
		if a.Worktrees != nil {
			a.Worktrees.Wait()
		}
		return err
	})
}

func printCreated(out io.Writer, session sessionsdomain.Session) error {
	p := newPrinter(out)
	p.printf("session %s (%s)\n", session.ID, session.Name)
	p.printf("branch   %s from %s\n", session.Branch, session.BaseBranch)
	for _, checkout := range session.Checkouts() {
		p.printf("worktree %s\n", checkout.Worktree)
	}
	p.printf("folder   %s\n", session.Dir)
	p.printf("attach   %s sessions attach %s\n", binaryName(), session.ID)
	return p.err
}

// sessionAccount is the account a session the host's CLI makes is for: the
// one named, which must be paired here, or the first paired. A machine
// paired with none makes sessions that are no account's.
func (a *App) sessionAccount(named string) (string, error) {
	accounts, err := a.Identities.Accounts()
	if err != nil {
		return "", err
	}
	if named == "" {
		if len(accounts) == 0 {
			return "", nil
		}
		return accounts[0], nil
	}
	if _, err := a.Identities.For(named); err != nil {
		return "", err
	}
	return named, nil
}

// ListSessions prints what this host is running.
func (a *App) ListSessions(ctx context.Context, out io.Writer) error {
	sessions := a.listed(ctx)
	if len(sessions) == 0 {
		p := newPrinter(out)
		p.println("no sessions on this host")
		return p.err
	}
	tw := tabwriter.NewWriter(out, 0, 0, 2, ' ', 0)
	p := newPrinter(tw)
	p.printf("ID\tSTATE\tAGENT\tREPO\tBRANCH\tWINDOWS\tAGE\n")
	for _, session := range sessions {
		repo, branch := session.Repo, session.Branch
		if session.Place == sessionsdomain.PlaceFolder {
			// A folder session is on whatever the folder is on; its row
			// says where it runs instead.
			repo, branch = session.Folder, "-"
		}
		p.printf("%s\t%s\t%s\t%s\t%s\t%d\t%s\n", session.ID, session.State, session.Agent,
			repo, branch, len(session.Windows), age(session.Created))
	}
	if p.err != nil {
		return p.err
	}
	if err := tw.Flush(); err != nil {
		return err
	}
	for _, session := range sessions {
		if session.LoginURL != "" {
			if _, err := fmt.Fprintf(out, "\n%s is waiting for a login: %s\n", session.ID, session.LoginURL); err != nil {
				return err
			}
		}
	}
	return nil
}

// listed is every session, its state read off its screen now rather than when
// the runner last looked. A pass that fails still answers what is recorded: a
// listing that could not ask tmux, or that finds another command at work, is
// better than none.
func (a *App) listed(ctx context.Context) []sessionsdomain.Session {
	if daemon := a.daemonSocket(); daemon.answers(ctx) {
		var out struct {
			Sessions []sessionsdomain.Session `json:"sessions"`
		}
		if err := daemon.call(ctx, http.MethodGet, "/v1/sessions", nil, &out); err == nil {
			return out.Sessions
		}
	}
	release, free, err := filelock.TryAcquire(a.Paths.SessionsLock())
	if err != nil || !free {
		return a.Sessions.List()
	}
	defer release()
	var sessions []sessionsdomain.Session
	if err := a.changeHere(func() error {
		sessions, _ = a.Sessions.RefreshAll(ctx)
		return nil
	}); err != nil {
		return a.Sessions.List()
	}
	return sessions
}

// AttachSession hands this terminal to tmux. The runner's own PTY streaming
// is for the browser; from a shell on the host, the right answer is to become
// `tmux attach` rather than to proxy bytes through a second process.
func (a *App) AttachSession(id string, window int) error {
	session, err := a.Sessions.Get(id)
	if err != nil {
		return err
	}
	if !session.State.Live() {
		return sessionsdomain.ErrNotRunning.WithDetail(
			"session %s is %s; run `%s sessions restart %s`", id, session.State, binaryName(), id)
	}
	if _, ok := session.Window(window); !ok {
		return sessionsdomain.ErrNotFound.WithDetail("%v: %d", sessionsdomain.ErrNoSuchWindow, window)
	}
	binary, err := exec.LookPath("tmux")
	if err != nil {
		return sessionsdomain.ErrTmux.WithCause(err)
	}
	args := []string{"tmux", "-L", sessionsdomain.Socket, "-f", a.tmuxConfigPath(), "attach-session", "-t", session.Target(window)}
	// Replace this process: the terminal is tmux's from here, and there is
	// nothing left for the runner to do in between.
	return syscall.Exec(binary, args, os.Environ()) //nolint:gosec // binary came from exec.LookPath, arguments built here
}

// RestartSession recreates window 0 where the session ran.
func (a *App) RestartSession(ctx context.Context, out io.Writer, id string) error {
	if err := namesSession(id); err != nil {
		return err
	}
	var session sessionsdomain.Session
	if err := a.changeSessions(ctx, func(daemon Delegation) error {
		return daemon.call(ctx, http.MethodPost, sessionPath(id, "restart"), localapi.RestartRequest{Shell: shellGit()}, &session)
	}, func() (err error) {
		session, err = a.Sessions.Restart(ctx, id)
		return err
	}); err != nil {
		return err
	}
	p := newPrinter(out)
	p.printf("session %s is %s again in %s\n", session.ID, session.State, session.Cwd())
	return p.err
}

// CloseSessionOptions are `runner sessions close`'s flags.
type CloseSessionOptions struct {
	NoPush bool
	Force  bool
}

// CloseSession ends a session: push the branch, remove the worktree.
func (a *App) CloseSession(ctx context.Context, out io.Writer, id string, opts CloseSessionOptions) error {
	if err := namesSession(id); err != nil {
		return err
	}
	var session sessionsdomain.Session
	err := a.changeSessions(ctx, func(daemon Delegation) error {
		err := daemon.call(ctx, http.MethodPost, sessionPath(id, "close"), localapi.CloseRequest{
			Push: !opts.NoPush, Force: opts.Force, Shell: shellGit(),
		}, &session)
		if ctx.Err() != nil {
			return fmt.Errorf("the runner goes on closing session %s; `%s sessions ls` shows when it is closed: %w",
				id, binaryName(), ctx.Err())
		}
		if err != nil {
			// What is left of it, for the worktree to name below: read from
			// disk, since the daemon may be the one that stopped.
			if reloaded := a.Sessions.Reload(); reloaded == nil {
				session, _ = a.Sessions.Get(id)
			}
		}
		return err
	}, func() (err error) {
		session, err = a.Sessions.Close(ctx, id, sessionsapp.CloseInput{Push: !opts.NoPush, Force: opts.Force})
		return err
	})
	p := newPrinter(out)
	if err != nil {
		// A kept worktree is worth printing even though the close failed:
		// it is where the person's work still is.
		if session.State != sessionsdomain.StateClosed {
			for _, checkout := range session.Checkouts() {
				p.printf("worktree kept at %s\n", checkout.Worktree)
			}
		}
		return err
	}
	if session.Place == sessionsdomain.PlaceFolder {
		p.printf("session %s closed; %s is left as it is\n", session.ID, session.Folder)
		return p.err
	}
	if session.Worktree == "" {
		p.printf("session %s is not on this host; there was nothing to close\n", session.ID)
		return p.err
	}
	switch {
	case opts.NoPush:
		p.printf("session %s closed; the worktree is removed and %s was not pushed\n", session.ID, session.Branch)
	case session.Unpushed:
		p.printf("session %s closed; the worktree is removed, and %s could not be pushed\n", session.ID, session.Branch)
	default:
		p.printf("session %s closed; %s pushed and the worktree removed\n", session.ID, session.Branch)
	}
	return p.err
}

// OpenWindow adds a tab to a session: a plain shell in its worktree.
func (a *App) OpenWindow(ctx context.Context, out io.Writer, id string) error {
	if err := namesSession(id); err != nil {
		return err
	}
	var window sessionsdomain.Window
	if err := a.changeSessions(ctx, func(daemon Delegation) error {
		return daemon.call(ctx, http.MethodPost, sessionPath(id, "windows"), nil, &window)
	}, func() (err error) {
		window, err = a.Sessions.OpenWindow(ctx, id, sessionsapp.WindowInput{})
		return err
	}); err != nil {
		return err
	}
	p := newPrinter(out)
	p.printf("window %d opened; attach with `%s sessions attach %s --window %d`\n",
		window.Index, binaryName(), id, window.Index)
	return p.err
}

// endSessions ends every terminal the runner has on this host, or account's
// when it names one, and answers the ones it ended beside what went wrong.
func (a *App) endSessions(ctx context.Context, account string) (ended []string, err error) {
	err = a.changeSessions(ctx, func(daemon Delegation) error {
		var out localapi.Ended
		if err := daemon.call(ctx, http.MethodPost, "/v1/sessions/end", localapi.EndRequest{Account: account}, &out); err != nil {
			return err
		}
		ended = out.Sessions
		return out.Failed.Err()
	}, func() (err error) {
		if account == "" {
			ended, err = a.Sessions.EndAll(ctx)
		} else {
			ended, err = a.Sessions.ForAccount(account, nil).EndAll(ctx)
		}
		return err
	})
	return ended, err
}

// namesSession refuses what cannot be a session's id and would be another
// route in a path: an unset `$ID`, `.` and `..`.
func namesSession(id string) error {
	if id == "" || id == "." || id == ".." {
		return sessionsdomain.ErrInvalidInput.WithDetail("%q is not a session's id; `%s sessions ls` lists them", id, binaryName())
	}
	return nil
}

// sessionPath is what is done to a session, as a route of the daemon's socket.
func sessionPath(id, action string) string {
	return "/v1/sessions/" + url.PathEscape(id) + "/" + action
}

// shellGit is what git needs of the shell this command was typed in, for the
// daemon to run it as this process would have.
func shellGit() localapi.Shell { return config.Shell(sessionsdomain.ShellGit) }

func (a *App) tmuxConfigPath() string { return a.Paths.Home + "/tmux.conf" }

func binaryName() string {
	executable, err := os.Executable()
	if err != nil {
		return "oppenheimer-runner"
	}
	parts := strings.Split(executable, "/")
	return parts[len(parts)-1]
}

func age(created time.Time) string {
	d := time.Since(created)
	switch {
	case d < time.Minute:
		return strconv.Itoa(int(d.Seconds())) + "s"
	case d < time.Hour:
		return strconv.Itoa(int(d.Minutes())) + "m"
	case d < 24*time.Hour:
		return strconv.Itoa(int(d.Hours())) + "h"
	default:
		return strconv.Itoa(int(d.Hours()/24)) + "d"
	}
}
