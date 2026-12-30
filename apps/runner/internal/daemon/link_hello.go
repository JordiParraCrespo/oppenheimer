package daemon

import (
	"context"
	"path/filepath"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host"
	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

func (h *linkHandler) Hello(ctx context.Context) (link.Hello, error) {
	facts, err := h.daemon.Host.Collect(ctx)
	if err != nil {
		return link.Hello{}, err
	}
	return link.Hello{
		RunnerVersion: h.daemon.Version,
		RunID:         h.reporter.RunID(),
		Host:          h.accountFacts(facts),
		Sessions:      h.snapshots(),
		Capabilities:  h.capabilities(),
	}, nil
}

// capabilities is what this host's hello offers.
func (h *linkHandler) capabilities() []string {
	named := []string{
		link.CapabilitySessionImage, link.CapabilitySessionCreateImages, link.CapabilitySessionFiles,
		link.CapabilityRepositoryPrepare, link.CapabilitySessionFolder, link.CapabilityFsList, link.CapabilityFsFind,
		link.CapabilitySessionCloud, link.CapabilitySessionCloudCodexThreads, link.CapabilitySessionCloudReply,
		link.CapabilitySessionWatch, link.CapabilitySessionTeleport, link.CapabilitySessionCloudAntigravity,
		link.CapabilitySharedPreview, link.CapabilityTranscriptRead, link.CapabilityHostExec, link.CapabilityBotTurn, link.CapabilityBotHome, link.CapabilityBotHomeWrite, link.CapabilityBotComputer, link.CapabilityBotJob, link.CapabilityBotTools, link.CapabilityBotGuests, link.CapabilityBotSubscription, link.CapabilityTerminalDrive,
		link.CapabilityComputerUse, link.CapabilityBrowserUse, link.CapabilityBrowserVerified, link.CapabilityHostSettings, link.CapabilityHostRemoteControl, link.CapabilityHostPreferences, link.CapabilityHostDiagnose,
		link.CapabilitySessionWindowsList, link.CapabilitySessionWindowAgent, link.CapabilitySessionChangesRead,
	}
	for _, r := range h.routes {
		named = append(named, r.Capabilities()...)
	}
	return named
}

func (h *linkHandler) Heartbeat(ctx context.Context) (link.Heartbeat, error) {
	facts, err := h.daemon.Host.Collect(ctx)
	if err != nil {
		return link.Heartbeat{}, err
	}
	return h.heartbeatFrom(facts), nil
}

func (h *linkHandler) heartbeatFrom(facts hostdomain.Facts) link.Heartbeat {
	// The channel is the machine's, kept by its first identity.
	channel := h.identity.Channel
	if h.daemon != nil && h.daemon.Pairing != nil {
		if machine, err := h.daemon.Pairing.Identity(); err == nil {
			channel = machine.Channel
		}
	}
	return link.Heartbeat{
		SentAt:   time.Now().UTC(),
		Channel:  string(channel),
		Host:     h.accountFacts(facts),
		Load:     link.Load{LoadAverage1m: loadAverage(), MemoryAvailableBytes: host.AvailableMemory()},
		Sessions: h.snapshots(),
	}
}

func (h *linkHandler) snapshots() []link.SessionSnapshot {
	sessions := h.view().List()
	out := make([]link.SessionSnapshot, 0, len(sessions))
	now := time.Now()
	for _, s := range sessions {
		// A host-only session is not the control plane's to reconcile, and
		// its id would get the whole hello or heartbeat refused.
		if !s.State.Live() || !sessionsdomain.KnownToControlPlane(s.ID) {
			continue
		}
		snapshot := link.SessionSnapshot{
			SessionID:    s.ID,
			Agent:        s.Agent.CatalogID(),
			Observed:     observedOf(s.State),
			StateSeconds: int(now.Sub(s.Updated).Seconds()),
			Windows:      []link.Window{},
		}
		for _, w := range s.Windows {
			snapshot.Windows = append(snapshot.Windows, link.Window{Index: w.Index, Name: w.Name})
		}
		if s.LoginURL != "" {
			url := s.LoginURL
			snapshot.LoginURL = &url
		}
		out = append(out, snapshot)
	}
	return out
}

// accountFacts is the host's facts as this link's account sees them: the
// claude.ai account its sessions' Claude Code is signed in as, read in the
// account's own Claude Code home when it has one.
func (h *linkHandler) accountFacts(facts hostdomain.Facts) hostdomain.Facts {
	if h.daemon == nil || h.daemon.Homes == nil {
		return facts
	}
	if home := h.daemon.Homes.Home(h.account(), sessionsdomain.AgentClaude); home != "" {
		facts.ClaudeAccount = host.ClaudeAccount(filepath.Join(home, ".claude.json"))
	}
	return facts
}
