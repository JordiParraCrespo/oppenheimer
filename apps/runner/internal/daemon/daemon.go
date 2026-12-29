// Package daemon is `runner run`, the host agent the service unit keeps alive.
// It has two scopes. The machine's is built once: the sessions and their loops,
// the updates, the local socket (Daemon). An account's is built for each one
// paired: its link to the control plane, its channels and the commands under
// way (linkHandler).
//
// It is handed the contexts already wired (Deps) and builds none of the
// machine's itself; internal/cli does.
package daemon

import (
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	devdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host"

	hostapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"

	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports"

	svcapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions"

	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/telegram"

	updapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp"
)

// Deps are the machine's contexts, as the composition root wired them: one of
// each, however many accounts are paired. What is an account's own, the link
// and its channels, the daemon builds for each (linkLoop).
type Deps struct {
	Paths   layout.Paths
	Version string

	// Identities is every account this machine is paired with, and Pairing the
	// first one's, which keeps the machine's settings.
	Identities *pairapp.Identities
	Pairing    *pairapp.Service
	// Preferences are the host's settings chosen from the console, as saved
	// when the process started; setting reads them.
	Preferences map[string]string

	Host    *hostapp.Service
	Service *svcapp.Service
	// Installed is the version the service unit would start.
	Installed func() string
	// Updates is nil on a host that is not paired.
	Updates *updapp.Service
	// Recovery rolls a failed update back, paired or not (noteBoot).
	Recovery *updapp.Service

	Sessions *sessionsapp.Service
	// Conversations reads a session's conversation off its agent's transcript.
	Conversations *sessionsapp.Conversations
	// Children is how a session's agent starts, tells and waits on others.
	Children *sessionsapp.Children
	// Clients counts who is attached to the sessions' terminals.
	Clients    sessionsapp.TerminalClients
	Worktrees  *sessions.Worktrees
	WorkFolder *sessions.WorkFolder
	// ClaudeCloud starts a task in Claude Code's cloud with an account's own
	// `claude` (link_cloud.go).
	ClaudeCloud func(account string, env []string) sessions.ClaudeCloud
	// Homes is where each account's agents keep their homes and logins.
	Homes AgentHomes

	// FindDevices looks for the devices this host offers its sessions. Run
	// calls it once, after the instance lock is held and the boot is counted,
	// so a second `runner run` never gets to it and a crash in it counts
	// towards a rollback.
	FindDevices func() (devices.Module, error)
	// Ports and Desktop are the zero module where the host offers none.
	Ports   ports.Module
	Desktop desktop.Module
	// BotTools carries a bot turn's calls to Oppenheimer's tools, from
	// `runner mcp` on the socket to the control plane on the link.
	BotTools *host.ToolBridge
	// WriteNote writes a session's note again, once a person moved the session
	// onto another device.
	WriteNote func(session sessionsdomain.Session, device *devdomain.Device)

	// CodexCloud and AntigravityCloud are ones a test hands in; without one,
	// each start uses the host's own sign-in (link_cloud_codex.go,
	// link_cloud_antigravity.go).
	CodexCloud       sessions.CodexCloud       //exhaustruct:optional
	AntigravityCloud sessions.AntigravityCloud //exhaustruct:optional
	// WhatsApp and Telegram are channels a test hands in; without one, each
	// account's link builds its own (startWhatsApp, startTelegram).
	WhatsApp whatsapp.Module //exhaustruct:optional
	Telegram telegram.Module //exhaustruct:optional
}

// AgentHomes is where an account's agents keep their homes, for what reads or
// runs them outside a session.
type AgentHomes interface {
	// EnvList points each agent at the account's own homes; empty for the
	// account that uses the person's.
	EnvList(account string) []string
	// Home is one agent's home of the account's own, empty when it uses the
	// person's.
	Home(account string, agent sessionsdomain.Agent) string
}

// Daemon is `runner run`: the machine's contexts, and one link per paired
// account.
type Daemon struct {
	Deps

	// devices is what FindDevices answered, the zero module until Run asked.
	devices devices.Module

	// links are the control-plane links, one per account, and the sessions'
	// publisher; each answers the credential helper for its own account's
	// sessions.
	links *accountLinks
	// started is when Run began.
	started time.Time
	// legacyDropped removes an older runner's identity once a link served.
	legacyDropped sync.Once
	// downloads keeps the runner's own update check and a round of agent
	// updates from running at once: two downloads on one link, and a
	// self-update restart landing in the middle of an agent's install.
	downloads turn
	// commands are what shells on this host asked for and is not done yet.
	commands hostCommands
	// starting and linksWanted are how far this process got, for the watch
	// over a start that hangs (hang_watch.go).
	starting    startStage
	linksWanted wantedLinks
}

// New is the daemon over deps. Nothing runs until Run.
func New(deps Deps) *Daemon {
	return &Daemon{Deps: deps, links: newAccountLinks(deps.Sessions)}
}

// setting is the value a host preference is in effect at.
func (d *Daemon) setting(env string) string { return layout.Setting(env, d.Preferences) }
