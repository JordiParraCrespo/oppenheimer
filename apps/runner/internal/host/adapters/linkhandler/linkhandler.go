// Package linkhandler is the host's own commands on the link: a bot running
// a program (`host.exec`), using the screen (`computer.act`) or a browser
// (`browser.act`), changing the host's switches (`host.settings.set`), and
// the folder picker's listings (`fs.list`, `fs.find`). Each goes through the
// host service, which reads this host's own policy first.
package linkhandler

import (
	"sync"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// Lanes. A command runs off the read loop on the lane its kind needs.
const (
	// laneExec is one lane per command id: a command runs the moment it
	// arrives, never queued behind another (the host service bounds how many
	// at once), so the control plane's wait for it is the run's own timeout.
	// Only a retry of the same id waits behind it.
	laneExec = "exec:"
	// laneComputer is the one lane every `computer.act` runs on: there is one
	// mouse, so actions happen in the order they were sent.
	laneComputer = "computer"
	// laneBrowser prefixes the lane of one bot's browser, so its actions keep
	// their order and two bots never wait on each other.
	laneBrowser = "browser:"
	// laneSettings is one lane for the host: two changes write the same files
	// in the order they were sent.
	laneSettings = "settings"
	// laneFsList is a lane of its own: a slow disk delays the next listing,
	// never a session.
	laneFsList = "fs:list"
	// laneFsFind is apart from listings: a search walks for up to a moment,
	// and stepping through folders must not wait on it.
	laneFsFind = "fs:find"
)

// shotsRemembered is how many screenshots and pages are kept for a retry:
// each is large, and a retry of an approved call follows its first try
// closely, so a few are enough.
const shotsRemembered = 4

// Preferences is where a host's preferences are kept and applied
// (idle stop, agent updates, the bots' channels, the device screen width,
// the release channel): the pairing identity and the service manager, which
// the daemon holds. Nil on a runner that keeps none.
type Preferences interface {
	// Save writes the preferences a change gives, after checking every one,
	// so a value that does not read changes nothing. It reports whether
	// anything changed.
	Save(m link.HostSettingsSet) (changed bool, err error)
	// Restarts reports whether a change is applied by restarting now: each is
	// read once, when the runner starts.
	Restarts() bool
	// Current is the preferences as they will be in effect.
	Current(restarting bool) *link.HostPreferences
	// Restart restarts the runner to apply them, once the answer has left.
	Restart()
}

// Handler routes the host's commands to the host service.
type Handler struct {
	host *app.Service
	port link.Port
	// account is whose link this is: a job that names an account is told on that
	// account's link only.
	account string
	prefs   Preferences
	// execs, shots and pages answer a retried command with what it already
	// did, instead of running, clicking or browsing a second time.
	execs link.Replays[link.HostExecResult]
	shots link.Replays[link.ComputerScreen]
	pages link.Replays[link.BrowserPage]
	// turns are the bots' turns running here.
	turns botTurns
	// jobsWatched starts the jobs' watcher with the first link.
	jobsWatched sync.Once
	// tools carries the turns' tool calls; nil runs turns without them.
	tools *ToolBridge
}

var _ link.Route = (*Handler)(nil)

func New(host *app.Service, port link.Port, account string, prefs Preferences) *Handler {
	return &Handler{host: host, port: port, account: account, prefs: prefs}
}

// WithTools hands the bots' turns their Oppenheimer tools through bridge,
// which the daemon's socket asks on `runner mcp`'s behalf.
func (h *Handler) WithTools(bridge *ToolBridge) *Handler {
	if bridge == nil {
		return h
	}
	h.tools = bridge
	return h
}

// Capabilities is empty: what the host offers is named in the hello's fixed
// list, which every runner sends.
func (h *Handler) Capabilities() []string { return nil }

// LinkUp ends the bots' turns of the link before: the control plane failed
// them when it went, and could not stop them on this one. The first link
// starts the watcher of the bots' jobs, which reports each end once a link
// takes it.
func (h *Handler) LinkUp() {
	h.turns.stopAll()
	h.jobsWatched.Do(func() {
		crash.Go("watching the bots' jobs", func() { crash.Keep(h.port.Life(), "watching the bots' jobs", h.watchJobs) })
	})
	crash.Go("telling a new link of the bots' jobs", h.retellJobs)
}

// Takes is the host's commands, each run on the daemon's context, not the
// link's: a run outlives the link it was asked on and answers on the next.
func (h *Handler) Takes() []link.Take {
	return []link.Take{
		link.On(func(m link.HostExec) {
			h.port.Run(laneExec+m.CommandID, m, func() { h.exec(h.port.Life(), m) })
		}),
		link.On(func(m link.ComputerAct) {
			h.port.Run(laneComputer, m, func() { h.computerAct(h.port.Life(), m) })
		}),
		link.On(func(m link.BrowserAct) {
			h.port.Run(laneBrowser+m.Browser, m, func() { h.browserAct(h.port.Life(), m) })
		}),
		link.On(func(m link.HostSettingsSet) {
			h.port.Run(laneSettings, m, func() { h.setSettings(m) })
		}),
		link.On(func(m link.FsList) {
			h.port.Run(laneFsList, m, func() { h.listFolders(m) })
		}),
		link.On(func(m link.BotTurn) {
			onLink := h.turns.linkNow()
			h.port.Run(laneBotTurn+m.CommandID, m, func() { h.botTurn(m, onLink) })
		}),
		link.On(func(m link.BotComputerLook) {
			h.port.Run(laneBotComputer, m, func() { h.botComputerLook(m) })
		}),
		link.On(func(m link.BotComputerRead) {
			h.port.Run(laneBotComputer, m, func() { h.botComputerRead(m) })
		}),
		link.On(func(m link.BotHomeWrite) {
			h.port.Run(laneBotTurn+m.CommandID, m, func() { h.botHomeWrite(m) })
		}),
		link.On(func(m link.BotTurnStop) {
			h.turns.stop(m.CommandID)
		}),
		link.On(func(m link.BotToolListed) {
			if h.tools != nil {
				h.tools.answered(m.RequestID, toolAnswer{listed: &m})
			}
		}),
		link.On(func(m link.BotToolResult) {
			if h.tools != nil {
				h.tools.answered(m.RequestID, toolAnswer{result: &m})
			}
		}),
		link.On(func(m link.FsFind) {
			h.port.Run(laneFsFind, m, func() { h.findFolders(m) })
		}),
	}
}
