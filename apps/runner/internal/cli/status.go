package cli

import (
	"context"
	"fmt"
	"io"
	"text/tabwriter"
	"time"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"

	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"

	upddomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
)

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
