package cli

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"os"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"

	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"

	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// RegisterOptions are `runner register`'s flags.
type RegisterOptions struct {
	Token   string
	URL     string
	Name    string
	Force   bool
	Channel string
	// Workspaces is where sessions' checkouts will live; empty keeps the
	// current one (the default, or what an earlier install chose).
	Workspaces string
	// KeepExisting makes a re-run of the installer a repair: a host this
	// account already paired with this control plane keeps that identity,
	// instead of failing with "already paired". A host other accounts paired
	// gains this one.
	KeepExisting bool
	// Account is the account the token belongs to, when the install command
	// names it: a host it already paired is then kept without spending the
	// token. Without it the token is spent, and the control plane's answer
	// says whose it was.
	Account string
	// AllowContainer pairs a machine that looks temporary anyway.
	AllowContainer bool
}

// Register redeems a registration token and writes the identity. It sends the
// host's facts along, so the console can show what this machine is before
// anyone opens a session on it.
func (a *App) Register(ctx context.Context, out io.Writer, opts RegisterOptions) error {
	p := newPrinter(out)
	workspaces := a.Paths.Workspaces
	if opts.Workspaces != "" {
		dir, warnings, err := layout.ChooseWorkspaces(opts.Workspaces, a.Paths)
		if err != nil {
			return err
		}
		for _, warning := range warnings {
			p.printf("%s %s\n", p.look().Label("warn", "warning:"), warning)
		}
		workspaces = dir
	}
	// Facts describe the directory sessions will actually use, so the console
	// shows the chosen path and the free disk under it.
	facts, err := a.Host.CollectFor(ctx, workspaces)
	if err != nil {
		return err
	}
	if facts.Root {
		return hostdomain.ErrRoot.WithDetail(
			"re-run this as the account that will own the sessions, without sudo")
	}
	if !opts.AllowContainer {
		if reasons := host.Ephemeral(os.Getenv); len(reasons) > 0 {
			return hostdomain.ErrEphemeral.WithDetail(
				"%s. Pairing it would spend the one-time token on a host that disappears when this environment "+
					"ends; run the install on the machine you want to add, or pass --allow-container if this one is meant to last",
				strings.Join(reasons, "; "))
		}
	}

	if opts.KeepExisting && opts.Account != "" {
		if svc, err := a.Identities.For(opts.Account); err == nil {
			if identity, err := svc.Identity(); err == nil && !identity.Revoked() && sameOrigin(identity.ControlPlaneURL, opts.URL) {
				return a.keptPairing(ctx, p, out, identity, workspaces, facts)
			}
		}
	}

	encoded, err := json.Marshal(facts)
	if err != nil {
		return err
	}
	name := opts.Name
	if name == "" {
		name = facts.Hostname
	}

	// A machine paired with no account yet takes the machine's settings from
	// this pairing; one already paired keeps its own.
	accounts, err := a.Identities.Accounts()
	if err != nil {
		return err
	}
	first := len(accounts) == 0
	duplicate, duplicateErr := false, error(nil)
	identity, err := a.Identities.Register(ctx, pairapp.IdentitiesRegisterInput{
		Account:   opts.Account,
		Duplicate: func(revokeErr error) { duplicate, duplicateErr = true, revokeErr },
		RegisterInput: pairapp.RegisterInput{
			Token: opts.Token, ControlPlaneURL: opts.URL, Name: name, Facts: encoded, Force: opts.Force,
		},
	})
	if err != nil {
		if opts.KeepExisting && isAlreadyPaired(err) && identity.HostID != "" && sameOrigin(identity.ControlPlaneURL, opts.URL) {
			switch {
			case duplicate && duplicateErr == nil:
				// The install command named no account: the token was spent,
				// on a second host for this account.
				p.printf("%s the install command named no account, so its token paired this machine a second time for account %s; that second host was revoked and the existing one kept\n",
					p.look().Label("warn", "note:"), identity.Account())
			case duplicate:
				p.printf("%s the install command named no account, so its token paired this machine a second time for account %s, and that second host could not be revoked (%s); remove it in the console under Settings → Hosts. The existing one is kept\n",
					p.look().Label("warn", "warning:"), identity.Account(), problemLine(duplicateErr))
			}
			return a.keptPairing(ctx, p, out, identity, workspaces, facts)
		}
		return a.explainAlreadyPaired(err, identity, opts.URL)
	}
	look := p.look()
	if first || (len(accounts) > 0 && accounts[0] == identity.Account()) {
		if opts.Channel != "" {
			if _, err := a.Pairing.SetChannel(pairdomain.Channel(opts.Channel)); err != nil {
				return err
			}
		}
		if opts.Workspaces != "" {
			if _, err := a.Pairing.SetWorkspaces(workspaces); err != nil {
				return err
			}
		} else if err := layout.ExcludeFromIndexing(workspaces); err != nil {
			// A chosen directory got the opt-out from layout.ChooseWorkspaces; the
			// default gets it here, so pairing leaves both roots the same way.
			p.printf(look.Label("warn", "warning:")+" could not keep %s out of the desktop search index (%v); indexing a session's checkouts costs this host CPU it owes the agents\n", workspaces, err)
		}
	} else if opts.Workspaces != "" && workspaces != a.Paths.Workspaces {
		p.printf("%s the work folder is this machine's, shared by every account paired on it; it stays %s (move it with `%s workspaces --set`)\n",
			look.Label("warn", "note:"), a.Paths.Workspaces, binaryName())
		workspaces = a.Paths.Workspaces
	}
	machine, _ := a.Pairing.Identity()
	p.printf("%s (%s)\n", look.State("ok", "paired as "+look.Bold(identity.Name)), identity.HostID)
	if !first {
		p.printf("account %s added beside %d other account(s) on this machine; each is a host of its own\n",
			look.Bold(identity.Account()), len(accounts))
	}
	p.printf("control plane %s, channel %s\n", look.Accent(identity.ControlPlaneURL), machine.Channel)
	p.printf("sessions will live in %s\n", look.Bold(workspaces))
	if p.err != nil {
		return p.err
	}
	return a.printPreflight(ctx, out, facts)
}

// keptPairing is a re-run of the installer for an account already paired
// here: nothing is spent or replaced, and a work folder it names is moved to.
func (a *App) keptPairing(ctx context.Context, p *printer, out io.Writer, identity pairdomain.Identity, workspaces string, facts hostdomain.Facts) error {
	p.printf("%s (%s); keeping it — no second host for this account\n",
		p.look().State("ok", "already paired as "+p.look().Bold(identity.Name)), identity.HostID)
	if workspaces != a.Paths.Workspaces {
		if err := a.moveWorkspaces(ctx, p, workspaces); err != nil {
			return err
		}
	}
	if p.err != nil {
		return p.err
	}
	return a.printPreflight(ctx, out, facts)
}

func isAlreadyPaired(err error) bool {
	var prob *problem.Error
	return errors.As(err, &prob) && prob.Code == pairdomain.ErrAlreadyRegisted.Code
}

// publicKeyFingerprint is SHA-256 of the raw host key, hex — the form the
// control plane computes at registration. An unreadable key prints as unknown.
func publicKeyFingerprint(encoded string) string {
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(raw) != ed25519.PublicKeySize {
		return "unknown"
	}
	return pairdomain.KeyFingerprint(ed25519.PublicKey(raw))
}

// explainAlreadyPaired adds to the service's PAIR_002 what a person needs to
// choose: where the host is paired now, where this command wanted it, and the
// two commands this binary accepts that get it there. The installer takes
// neither flag, so the advice names the runner itself. Any other error, or a
// PAIR_002 whose identity cannot be read back, is returned as it came.
func (a *App) explainAlreadyPaired(err error, identity pairdomain.Identity, requested string) error {
	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != pairdomain.ErrAlreadyRegisted.Code || identity.HostID == "" {
		return err
	}
	current := strings.TrimRight(identity.ControlPlaneURL, "/")
	requested = strings.TrimRight(strings.TrimSpace(requested), "/")
	where := "with " + current + ", and this command asks to pair it with " + requested
	if sameOrigin(current, requested) {
		where = "with this control plane (" + current + ")"
	}
	return pairdomain.ErrAlreadyRegisted.WithDetail(
		"this host is already paired with account %s as %s (%s) %s. To pair it again: run `%s unpair %s`, which unpairs it at %s, "+
			"then run the install command from Add host again. "+
			"Or replace that pairing in place with `%s register --url %s --force` (token in OPPENHEIMER_REGISTRATION_TOKEN); "+
			"the old host then stays listed at %s until you remove it there under Settings → Hosts",
		identity.Account(), identity.Name, identity.HostID, where, binaryName(), identity.Account(), current,
		binaryName(), requested, current).WithCause(err)
}

// sameOrigin compares two control-plane URLs the way a runner dials them.
func sameOrigin(a, b string) bool {
	return strings.EqualFold(strings.TrimRight(strings.TrimSpace(a), "/"), strings.TrimRight(strings.TrimSpace(b), "/"))
}
