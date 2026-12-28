package cli

import (
	"context"
	"io"
	"os"
	"text/tabwriter"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"

	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"

	updapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/app"

	upddomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
)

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
	return a.Binaries.InstallRunning(executable, a.Version)
}

func updapplyOptions(opts UpdateOptions) updapp.ApplyOptions {
	return updapp.ApplyOptions{Force: opts.Force}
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
