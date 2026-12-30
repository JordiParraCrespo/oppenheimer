package cli

import (
	"bufio"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"text/tabwriter"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/daemon"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// ListIdentities lists the accounts this machine is paired with, the first
// paired first: each is a host of its own in that account.
func (a *App) ListIdentities(out io.Writer) error {
	identities, err := a.Identities.All()
	tw := tabwriter.NewWriter(out, 0, 0, 2, ' ', 0)
	p := newPrinter(tw)
	look := LookFor(out)
	if len(identities) == 0 && err == nil {
		p.println("this machine is not paired with any account; run the install command from Add host")
	}
	for i, identity := range identities {
		state := look.State("ok", "paired")
		if identity.Revoked() {
			state = look.State("fail", "unpaired by the control plane")
		}
		note := ""
		if i == 0 {
			note = "  " + look.Dim("keeps the machine's settings")
		}
		sessions := len(a.Sessions.ForAccount(identity.Account(), nil).List())
		p.printf("%s\t%s\t%s\t%s\t%d session(s)%s\n", identity.Account(), identity.Name, identity.HostID, state, sessions, note)
	}
	if p.err != nil {
		return p.err
	}
	if err := tw.Flush(); err != nil {
		return err
	}
	return err
}

// UnpairOptions are `runner unpair`'s flags.
type UnpairOptions struct {
	// Yes skips the confirmation, which a run with no terminal needs.
	Yes bool
	// Force ends the account's running sessions instead of refusing.
	Force bool
}

// Unpair removes one account from this machine: its host at the control
// plane, its identity, its channels and its folder in the work folder, with
// every checkout in it. The machine's other accounts keep theirs. It names
// what it deletes and asks first, and refuses while the account has sessions
// running unless Force, which ends them.
func (a *App) Unpair(ctx context.Context, in io.Reader, out io.Writer, account string, opts UnpairOptions) error {
	p := newPrinter(out)
	svc, err := a.Identities.For(account)
	if err != nil {
		return err
	}
	identity, err := svc.Identity()
	if err != nil {
		return err
	}
	view := a.Sessions.ForAccount(account, nil)
	var running []string
	for _, session := range view.List() {
		if session.State.Live() {
			running = append(running, session.ID)
		}
	}
	if len(running) > 0 && !opts.Force {
		return problem.ErrConflict.WithDetail(
			"%d session(s) of account %s are still running on this host (%s); close them, or re-run with --force to end them",
			len(running), account, strings.Join(running, ", "))
	}
	workFolder := sessionsdomain.Layout{Root: a.Paths.Workspaces}.Account(account)
	doomed := []string{filepath.Join(a.Paths.Home, "identities", account)}
	if info, err := os.Stat(workFolder); err == nil && info.IsDir() {
		doomed = append(doomed, workFolder)
	}
	for _, shared := range []string{a.Paths.WhatsApp(), a.Paths.Telegram()} {
		if a.channelOwnedBy(shared, account) {
			doomed = append(doomed, shared)
		}
	}
	look := p.look()
	p.printf("this unpairs %s (%s) from account %s at %s, and deletes:\n",
		look.Bold(identity.Name), identity.HostID, look.Bold(account), identity.ControlPlaneURL)
	for _, path := range doomed {
		p.printf("  %s\n", path)
	}
	if len(doomed) > 1 {
		p.println("every checkout of this account's sessions goes with its folder, pushed or not")
	}
	if p.err != nil {
		return p.err
	}
	if !opts.Yes {
		if !askedYes(in, out, "unpair "+account+"?") {
			return problem.ErrConflict.WithDetail("nothing was unpaired; pass --yes to unpair without asking")
		}
	}

	var errs []error
	// Asked with none running too: a create cut short leaves a terminal, and
	// is not one of the sessions listed.
	ended, err := a.endSessions(ctx, account)
	if len(ended) > 0 {
		p.printf("ended %d session(s)\n", len(ended))
	}
	if err != nil {
		return errors.Join(err, p.err)
	}
	result, err := a.Identities.Unpair(ctx, account)
	switch {
	case err != nil:
		return errors.Join(err, p.err)
	case result.Revoked():
		p.println(look.State("ok", "host revoked at the control plane and identity erased"))
	default:
		errs = append(errs, a.printStillPaired(p, result))
	}
	for _, path := range doomed[1:] {
		if err := os.RemoveAll(path); err != nil {
			errs = append(errs, err)
			continue
		}
		p.printf("deleted %s\n", path)
	}
	return errors.Join(append(errs, p.err)...)
}

// channelOwnedBy reports whether a channel folder an older runner kept is
// account's (daemon.LegacyChannelOwner).
func (a *App) channelOwnedBy(shared, account string) bool {
	owner, _, ok := daemon.LegacyChannelOwner(a.Identities, shared)
	return ok && owner == account
}

// askedYes asks a yes-or-no question on a terminal; with none, the answer is
// no.
func askedYes(in io.Reader, out io.Writer, question string) bool {
	file, ok := in.(*os.File)
	if !ok || !sessions.IsTerminal(file) {
		return false
	}
	p := newPrinter(out)
	p.printf("%s [y/N] ", question)
	line, _ := bufio.NewReader(in).ReadString('\n')
	answer := strings.ToLower(strings.TrimSpace(line))
	return answer == "y" || answer == "yes"
}
