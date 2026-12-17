package cli

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/system"
	hostapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/adapters/binaries"
	updapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/app"
	upddomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// Exit codes are a public contract: a script that wraps the installer can
// branch on them, so a number never changes meaning once published.
const (
	ExitOK          = 0
	ExitFailure     = 1
	ExitUsage       = 2
	ExitAuth        = 3
	ExitForbidden   = 4
	ExitNotFound    = 5
	ExitUnreachable = 6
	// ExitIncomplete is an uninstall that erased this host's identity but
	// could not unpair it at the control plane (PAIR_009): done here, not
	// there, and a person still has to remove the host from the console.
	ExitIncomplete = 7
)

// exitByCode is the outcomes whose exit code is not their status's: a
// partial result that a status alone would read as something else.
var exitByCode = map[string]int{
	pairdomain.ErrStillPaired.Code: ExitIncomplete,
}

// exitForCode finds an outcome in exitByCode anywhere in err's tree, so an
// uninstall whose service removal also failed still exits as incomplete
// rather than as the first problem joined before it.
func exitForCode(err error) (int, bool) {
	var prob *problem.Error
	if errors.As(err, &prob) {
		if code, ok := exitByCode[prob.Code]; ok {
			return code, true
		}
	}
	var joined interface{ Unwrap() []error }
	if errors.As(err, &joined) {
		for _, e := range joined.Unwrap() {
			if code, ok := exitForCode(e); ok {
				return code, true
			}
		}
	}
	return 0, false
}

// ExitCode maps an error onto the contract. A problem document carries the
// status that decides it; anything else is a plain failure.
func ExitCode(err error) int {
	if err == nil {
		return ExitOK
	}
	if code, ok := exitForCode(err); ok {
		return code
	}
	var prob *problem.Error
	if !errors.As(err, &prob) {
		return ExitFailure
	}
	switch prob.Status {
	case http.StatusUnauthorized:
		return ExitAuth
	case http.StatusForbidden:
		return ExitForbidden
	case http.StatusNotFound, http.StatusPreconditionRequired:
		return ExitNotFound
	case http.StatusBadGateway, http.StatusServiceUnavailable, http.StatusGatewayTimeout:
		return ExitUnreachable
	default:
		return ExitFailure
	}
}

// printer writes the CLI's output and remembers the first failure, so a
// closed pipe is reported once instead of ignored at every line.
type printer struct {
	w   io.Writer
	err error
}

func newPrinter(w io.Writer) *printer { return &printer{w: w} }

func (p *printer) printf(format string, args ...any) {
	if p.err != nil {
		return
	}
	_, p.err = fmt.Fprintf(p.w, format, args...)
}

func (p *printer) println(args ...any) {
	if p.err != nil {
		return
	}
	_, p.err = fmt.Fprintln(p.w, args...)
}

// look is how the printer's writer is decorated: plain unless it is a
// terminal (look.go).
func (p *printer) look() Look { return LookFor(p.w) }

func (p *printer) print(text string) {
	if p.err != nil {
		return
	}
	_, p.err = io.WriteString(p.w, text)
}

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
		dir, warnings, err := ChooseWorkspaces(opts.Workspaces, a.Paths)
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
	host := a.Host
	if workspaces != a.Paths.Workspaces {
		host = hostapp.New(hostapp.Options{Prober: system.New(), WorkspaceRoot: workspaces, Version: a.Version})
	}
	facts, err := host.Collect(ctx)
	if err != nil {
		return err
	}
	if facts.Root {
		return hostdomain.ErrRoot.WithDetail(
			"re-run this as the account that will own the sessions, without sudo")
	}
	if !opts.AllowContainer {
		if reasons := system.Ephemeral(os.Getenv); len(reasons) > 0 {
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
		} else if err := ExcludeFromIndexing(workspaces); err != nil {
			// A chosen directory got the opt-out from ChooseWorkspaces; the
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

// Workspaces prints where sessions live and why, or moves them to dir.
func (a *App) Workspaces(ctx context.Context, out io.Writer, dir string) error {
	p := newPrinter(out)
	if dir == "" {
		p.printf("%s (%s)\n", a.Paths.Workspaces, a.Paths.WorkspacesSource)
		return p.err
	}
	chosen, warnings, err := ChooseWorkspaces(dir, a.Paths)
	if err != nil {
		return err
	}
	for _, warning := range warnings {
		p.printf("%s %s\n", p.look().Label("warn", "warning:"), warning)
	}
	if err := a.moveWorkspaces(ctx, p, chosen); err != nil {
		return err
	}
	return p.err
}

// moveWorkspaces points new sessions at dir. It moves nothing: every session
// whose folder is still on disk under the old work folder has to be closed
// first, because git wrote that directory's absolute path into each worktree
// and tmux may be running in it. Closing a session removes its folder, so the
// question is asked of the disk, not of the session's state: a close that kept
// the worktree still holds it, and a session whose folder is gone does not. A
// folder session runs in a folder of the person's, which nothing here moves.
// The old directory, its stores included, is left for the user to delete.
func (a *App) moveWorkspaces(ctx context.Context, p *printer, dir string) error {
	if a.Paths.WorkspacesSource == "env" {
		return hostdomain.ErrWorkspaces.WithDetail(
			"%s is set, and it wins over a saved directory; unset it to choose one here", EnvWorkspaces)
	}
	if dir == a.Paths.Workspaces {
		p.printf("sessions already live in %s\n", dir)
		return nil
	}
	var held []string
	for _, session := range a.Sessions.List() {
		under := hasCheckoutUnder(a.Paths.Workspaces, session.Dir)
		for _, checkout := range session.Checkouts() {
			under = under || hasCheckoutUnder(a.Paths.Workspaces, checkout.Worktree)
		}
		if under {
			held = append(held, session.ID)
		}
	}
	if len(held) > 0 {
		return problem.ErrConflict.WithDetail(
			"%d session(s) still have checkouts in %s (%s); close them with `%s sessions close <id>` before moving where sessions live",
			len(held), a.Paths.Workspaces, strings.Join(held, ", "), binaryName())
	}
	if _, err := a.Pairing.SetWorkspaces(dir); err != nil {
		return err
	}
	p.printf("sessions will live in %s; %s is left as it is\n", dir, a.Paths.Workspaces)
	// The daemon reads the directory once, at start.
	if status, err := a.Service.Status(ctx); err == nil && status.Running {
		if err := a.Service.Restart(ctx); err != nil {
			return err
		}
		p.println("service restarted to pick it up")
	}
	return nil
}

// hasCheckoutUnder reports whether worktree, a session's folder or its
// checkout, is a directory on disk inside dir.
func hasCheckoutUnder(dir, worktree string) bool {
	if worktree == "" {
		return false
	}
	rel, err := filepath.Rel(dir, worktree)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return false
	}
	info, err := os.Stat(worktree)
	return err == nil && info.IsDir()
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

// Status prints what a person needs to answer "the state of this host".
func (a *App) Status(ctx context.Context, out io.Writer) error {
	facts, err := a.Host.Collect(ctx)
	if err != nil {
		return err
	}
	look := LookFor(out)
	look.Banner(out, " "+look.Dim(a.Version), "the state of this host")
	tw := tabwriter.NewWriter(out, 0, 0, 2, ' ', 0)
	p := newPrinter(tw)
	p.printf("runner\t%s\n", a.Version)
	p.printf("platform\t%s %s (%s)\n", facts.Platform, facts.OSVersion, facts.Arch)
	p.printf("account\t%s@%s\n", facts.User, facts.Hostname)

	machine, pairErr := a.Pairing.Identity()
	identities, identitiesErr := a.Identities.All()
	switch {
	case pairErr != nil:
		p.printf("paired\t%s — %s\n", look.State("fail", "no"), detail(pairErr))
	default:
		for _, identity := range identities {
			if identity.Revoked() {
				p.printf("paired\t%s %s — unpaired by the control plane on %s; pair it again from Add host, or run %s\n",
					identity.Account(), look.State("fail", "no"), identity.RevokedAt.Format(time.RFC3339),
					look.Accent("`oppenheimer-runner unpair "+identity.Account()+"`"))
				continue
			}
			p.printf("paired\t%s as %s (%s)\n", identity.Account(), look.State("ok", identity.HostID), look.Accent(identity.ControlPlaneURL))
			// The same value the control plane stores for this host and quotes
			// in the "a new machine was paired" email, so a person can check
			// the email is about this machine.
			p.printf("key\t%s\n", publicKeyFingerprint(identity.PublicKey))
		}
		if identitiesErr != nil {
			p.printf("paired\t%s\n", look.State("fail", detail(identitiesErr)))
		}
		p.printf("channel\t%s%s\n", machine.Channel, pinSuffix(machine))
	}
	if version, err := a.Identities.Version(); err == nil && version > 0 {
		layout := "one identity per account"
		if version == 1 {
			layout = "one identity, as an older runner kept it; moved on the service's next start"
		}
		p.printf("layout\t%d (%s)\n", version, layout)
	}

	if status, err := a.Service.Status(ctx); err == nil {
		state := look.State("warn", "stopped")
		if status.Running {
			state = look.State("ok", "running")
		}
		if !status.Installed {
			state = look.State("fail", "not installed")
		}
		p.printf("service\t%s (%s) %s\n", state, status.Kind, look.Dim(status.Detail))
	} else {
		p.printf("service\t%s\n", look.State("fail", detail(err)))
	}

	if current, err := a.Binaries.Current(); err == nil {
		p.printf("linked\t%s\n", current)
	}
	if a.Updates != nil {
		if state, err := a.Updates.State(); err == nil && state.To != "" {
			p.printf("last update\t%s → %s (%s)%s\n", state.From, state.To, state.Phase, errorSuffix(state))
		}
	}
	for _, tool := range facts.Tools {
		value := look.State("fail", "not found")
		if tool.Found() {
			value = look.State("ok", tool.Version)
		} else if !tool.Required {
			value = look.State("warn", "not found (sessions still open): ") + look.Accent(installHintFor(facts.Platform, tool.Name))
		}
		p.printf("%s\t%s\n", tool.Name, value)
	}
	p.printf("disk\t%s free on %s (%s)\n", hostdomain.HumanBytes(facts.DiskFreeBytes), facts.WorkspacePath, a.Paths.WorkspacesSource)
	if p.err != nil {
		return p.err
	}
	if err := tw.Flush(); err != nil {
		return err
	}
	if facts.Validate() != nil {
		// Print first, then fail: a script that wraps `runner status` wants
		// the exit code, and a person wants the table above it.
		if _, err := fmt.Fprintln(out); err != nil {
			return err
		}
		_, err := a.Host.Preflight(ctx)
		return err
	}
	return nil
}

// UpdateOptions are `runner update`'s flags.
type UpdateOptions struct {
	Check    bool
	Force    bool
	Pin      string
	Unpin    bool
	Rollback bool
}

// Update checks, applies, pins or rolls back.
func (a *App) Update(ctx context.Context, out io.Writer, opts UpdateOptions) error {
	p := newPrinter(out)
	switch {
	case opts.Unpin:
		identity, err := a.Pairing.SetPin("")
		if err != nil {
			return err
		}
		p.printf("unpinned; this host follows the %s channel again\n", identity.Channel)
		return nil
	case opts.Pin != "":
		identity, err := a.Pairing.SetPin(opts.Pin)
		if err != nil {
			return err
		}
		p.printf("pinned to %s; no automatic update will be applied\n", identity.PinnedVersion)
		return p.err
	}
	if a.Updates == nil {
		return pairdomain.ErrNotRegistered.WithDetail(
			"updates need a paired host: run the install command from Add host")
	}
	if opts.Rollback {
		if err := a.Updates.Rollback(ctx); err != nil {
			return err
		}
		p.println("rolled back to the previous version")
		return p.err
	}
	if opts.Check {
		plan, err := a.Updates.Check(ctx)
		if err != nil {
			return err
		}
		p.printf("%s → %s: %s (%s)\n", plan.From, plan.To, plan.Action, plan.Reason)
		return p.err
	}
	plan, err := a.Updates.Apply(ctx, updapplyOptions(opts))
	if err != nil {
		return err
	}
	switch plan.Action {
	case upddomain.ActionNone:
		p.printf("%s is current: %s\n", plan.From, plan.Reason)
	case upddomain.ActionUpdate:
		p.printf("%s is available: %s\n", plan.To, plan.Reason)
	case upddomain.ActionUpdateNow, upddomain.ActionBlocked:
		p.printf("updated %s → %s; the service is restarting\n", plan.From, plan.To)
	}
	return p.err
}

// LinkRunning points `current` at the binary that is executing, which is what
// the installer does after placing the first version: from then on the
// service unit and every update go through the symlink.
func (a *App) LinkRunning() error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	resolved, err := filepath.EvalSymlinks(executable)
	if err != nil {
		resolved = executable
	}
	// Already inside the layout (an update installed it): just link.
	if filepath.Dir(resolved) == a.Paths.Bin() || strings.HasPrefix(resolved, a.Paths.Bin()+string(filepath.Separator)) {
		return a.Binaries.Activate(a.Version)
	}
	// Run from inside an app bundle: the bundle is what gets installed.
	if bundle, ok := binaries.BundleOf(resolved); ok {
		resolved = bundle
	}
	if err := a.Binaries.Promote(resolved, a.Version); err != nil {
		if !strings.Contains(err.Error(), "exist") {
			return err
		}
	}
	return a.Binaries.Activate(a.Version)
}

func (a *App) printPreflight(ctx context.Context, out io.Writer, facts hostdomain.Facts) error {
	p := newPrinter(out)
	if err := facts.Validate(); err != nil {
		p.printf("preflight: %s\n", p.look().State("fail", err.Error()))
		if p.err != nil {
			return p.err
		}
		_, preflightErr := a.Host.Preflight(ctx)
		return preflightErr
	}
	p.println("preflight: " + p.look().State("ok", "ok"))
	return p.err
}

func updapplyOptions(opts UpdateOptions) updapp.ApplyOptions {
	return updapp.ApplyOptions{Force: opts.Force}
}

// problemLine is a problem as one line — title, detail, code — the way the
// command line prints an error, so a nested cause reads the same.
func problemLine(err error) string {
	var prob *problem.Error
	if !errors.As(err, &prob) {
		return err.Error()
	}
	text := prob.Title
	if prob.Detail != "" {
		text += ": " + prob.Detail
	}
	if prob.Code != "" {
		text += " (" + prob.Code + ")"
	}
	return text
}

func isNotPaired(err error) bool {
	var prob *problem.Error
	return errors.As(err, &prob) && prob.Code == "PAIR_001"
}

func detail(err error) string {
	var prob *problem.Error
	if errors.As(err, &prob) && prob.Detail != "" {
		return prob.Detail
	}
	return err.Error()
}

func pinSuffix(identity pairdomain.Identity) string {
	if identity.Pinned() {
		return " (pinned to " + identity.PinnedVersion + ")"
	}
	return ""
}

func errorSuffix(state upddomain.State) string {
	if state.Error == "" {
		return ""
	}
	return ": " + state.Error
}

// AgentsUpdate runs every installed agent CLI's own updater now, the round
// `run` does hourly, and prints what each came to. It fails when any updater
// did, so a script can tell.
func (a *App) AgentsUpdate(ctx context.Context, out io.Writer) error {
	results := a.Host.UpdateAgents(ctx)
	tw := tabwriter.NewWriter(out, 0, 0, 2, ' ', 0)
	p := newPrinter(tw)
	if len(results) == 0 {
		p.println("no agent CLI is installed on this host")
	}
	failed := 0
	for _, r := range results {
		switch r.Outcome {
		case hostdomain.AgentUpdated:
			p.printf("%s\tupdated\t%s → %s\n", r.Tool, r.From, r.To)
		case hostdomain.AgentCurrent:
			p.printf("%s\tcurrent\t%s\n", r.Tool, r.To)
		case hostdomain.AgentUpdateFailed:
			failed++
			p.printf("%s\tfailed\t%s\n", r.Tool, r.Detail)
		}
	}
	if err := tw.Flush(); err != nil {
		return err
	}
	if p.err != nil {
		return p.err
	}
	if failed > 0 {
		return hostdomain.ErrAgentUpdate.WithDetail("%d of %d failed; run the agent's own updater to see why", failed, len(results))
	}
	return nil
}
