package cli

import (
	"context"
	"log/slog"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/daemon"

	devdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/domain"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// installed is the version the service unit would start; empty where nothing is
// linked, as in development.
func (a *App) installed() string {
	version, err := a.Binaries.Current()
	if err != nil {
		return ""
	}
	return version
}

// Run is the host agent, the process the service unit starts: the daemon over
// the contexts New wired.
func (a *App) Run(ctx context.Context, logger *slog.Logger, opts daemon.RunOptions) error {
	return daemon.New(daemon.Deps{
		Paths: a.Paths, Version: a.Version,
		Identities: a.Identities, Pairing: a.Pairing, Preferences: a.Preferences,
		Host: a.Host, Service: a.Service, Installed: a.installed, Updates: a.Updates, Recovery: a.Recovery,
		Sessions: a.Sessions, Conversations: a.Conversations, Children: a.Children, Clients: a.Clients,
		Worktrees: a.Worktrees, WorkFolder: a.WorkFolder, ClaudeCloud: a.ClaudeCloud, Homes: a.Homes,
		FindDevices: a.findDevices, Ports: a.Ports, Desktop: a.Desktop, BotTools: a.BotTools,
		WriteNote: func(session sessionsdomain.Session, device *devdomain.Device) {
			writeSessionNote(session, a.Ports.Service != nil, device)
		},
	}).Run(ctx, logger, opts)
}
