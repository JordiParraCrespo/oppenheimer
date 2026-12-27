package cli

import (
	"context"
	"errors"
	"io"
	"os"
	"strings"

	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"

	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// Install writes and starts the service unit.
func (a *App) Install(ctx context.Context, out io.Writer, print bool) error {
	p := newPrinter(out)
	unit, kind := a.Service.Unit()
	if print {
		rendered, err := unit.Render(kind)
		if err != nil {
			return err
		}
		p.print(rendered)
		return p.err
	}
	// The unit executes `current`; without it the service would start and
	// fail in a loop with nothing to tell the user why.
	if _, err := os.Stat(a.Paths.Current()); err != nil {
		if err := a.LinkRunning(); err != nil {
			return err
		}
	}
	status, err := a.Service.Install(ctx)
	if err != nil {
		return err
	}
	p.printf("%s (%s) at %s\n", p.look().State("ok", "service installed"), status.Kind, p.look().Dim(status.Path))
	if status.Detail != "" {
		p.printf("state: %s\n", status.Detail)
	}
	return p.err
}

// UninstallOptions are `runner uninstall`'s flags.
type UninstallOptions struct {
	// KeepIdentity removes the service but keeps the host paired.
	KeepIdentity bool
	// Force ends the runner's tmux sessions instead of refusing while they run.
	Force bool
}

// Uninstall removes the service and, unless told otherwise, the identity. It
// never touches the workspaces: that directory is the user's code.
//
// It refuses while any of the runner's tmux sessions is running, unless
// Force. The service unit deliberately leaves tmux up when the runner stops
// (`KillMode=process`, `AbandonProcessGroup`), which is what keeps sessions
// alive across an update — and would keep an agent working, unattended, with
// no control plane and no console, after an uninstall. So that is a choice the
// user makes with --force, which ends them; the checkouts stay on disk.
func (a *App) Uninstall(ctx context.Context, out io.Writer, opts UninstallOptions) error {
	p := newPrinter(out)
	running, err := a.Sessions.Running(ctx)
	if err != nil {
		return err
	}
	if len(running) > 0 && !opts.Force {
		return problem.ErrConflict.WithDetail(
			"%d session(s) are still running on this host (%s). Close them with `%s sessions close <id>`, "+
				"or re-run with --force to end them; their checkouts stay on disk",
			len(running), strings.Join(running, ", "), binaryName())
	}

	var errs []error
	if err := a.Service.Uninstall(ctx); err != nil {
		errs = append(errs, err)
	} else {
		p.println(p.look().State("ok", "service removed"))
	}
	// After the service is gone, so the daemon is not writing the same
	// session records while they are marked stopped.
	if opts.Force && len(running) > 0 {
		ended, err := a.Sessions.EndAll(ctx)
		p.printf("ended %d session(s); their checkouts are still in %s\n", len(ended), a.Paths.Workspaces)
		// A session that could not be ended is an agent still working. Stop
		// before the identity goes, so the host stays paired and visible, and
		// running this again can finish the job.
		if err != nil {
			p.println("the host is still paired: end the remaining sessions, then run this again")
			return errors.Join(append(errs, err, p.err)...)
		}
	}
	if !opts.KeepIdentity {
		// Every account this machine is a host in: uninstalling ends them all.
		accounts, err := a.Identities.Accounts()
		if err != nil {
			errs = append(errs, err)
		}
		if len(accounts) == 0 && err == nil {
			p.println("this host was not paired; nothing to revoke")
		}
		for _, account := range accounts {
			result, err := a.Identities.Unpair(ctx, account)
			switch {
			case isNotPaired(err):
				p.printf("account %s: not paired; nothing to revoke\n", account)
			case err != nil:
				errs = append(errs, err)
			case result.Revoked():
				p.println(p.look().State("ok", "host revoked at the control plane for account "+account+" and its identity erased"))
			default:
				errs = append(errs, a.printStillPaired(p, result))
			}
		}
	}
	p.printf("left in place: %s (your worktrees and code)\n", a.Paths.Workspaces)
	p.printf("left in place: %s (binaries and logs) — remove it by hand if you want it gone\n", a.Paths.Home)
	return errors.Join(append(errs, p.err)...)
}

// printStillPaired tells a person the uninstall is half done, and how to
// finish it. The key is gone, so this machine can no longer unpair itself:
// what is left is a signed-in person removing the host at the control plane.
// It returns the PAIR_009 the command exits with.
func (a *App) printStillPaired(p *printer, result pairapp.Unregistration) error {
	identity := result.Identity
	origin := strings.TrimRight(identity.ControlPlaneURL, "/")
	p.printf("identity erased, but %s (%s) is still paired at %s: %s\n",
		identity.Name, identity.HostID, origin, problemLine(result.RevokeErr))
	p.println("the control plane still lists this host and trusts its old key until it is removed there. To finish:")
	p.printf("  in the console: open %s/settings/hosts and choose Remove on %s\n", origin, identity.Name)
	p.printf("  or with an API token that has hosts:write: curl -X DELETE -H \"Authorization: Bearer $TOKEN\" %s/api/v1/hosts/%s\n",
		origin, identity.HostID)
	p.println("then pair this machine again with the install command from Add host")
	return pairdomain.ErrStillPaired.WithDetail("host %s at %s: %s; remove it in the console under Settings → Hosts",
		identity.HostID, origin, problemLine(result.RevokeErr)).WithCause(result.RevokeErr)
}
