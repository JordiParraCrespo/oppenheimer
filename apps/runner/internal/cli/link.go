package cli

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"path/filepath"
	"sync"
	"time"

	desktopapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop/app"
	devapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/direct"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/system"
	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	portsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports/app"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/lifecycle"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// eventRetry is how often event batches the link refused while it stayed up —
// a full control queue — are offered to it again.
const eventRetry = 5 * time.Second

// Host commands run off the read loop too, each on a lane of its own: a
// preflight must not queue behind a download that can take minutes. A lane
// key is otherwise a session id, a UUID, so these cannot collide with one.
const (
	laneHostUpdate    = "host:update"
	laneHostPreflight = "host:preflight"
	laneRepoPrepare   = "repo:"
)

// linkSender is the slice of the link the handler writes through, so a test
// can capture what it sends.
type linkSender interface {
	Send(message any) error
	SendFrame(ctx context.Context, attachmentID uint32, bytes []byte) error
}

// linkHandler is what the link does to this host: the composition root's
// mapping from 01's messages onto the session service, and the routes it
// builds for the contexts that take their own (link_routes.go). It holds the
// link's one table of open streams, which those routes reach through their
// link.Port.
type linkHandler struct {
	app      *App
	identity pairdomain.Identity
	// pairing is this identity's own: its key signs this link's assertions
	// and opens what is sealed to it.
	pairing *pairapp.Service
	// sessions is this account's view of the machine's sessions, the only
	// session source anything on this link reads (view).
	sessions *sessionsapp.AccountSessions
	viewOnce sync.Once
	// primary marks the first account's link, which keeps the machine's
	// channels where an older runner kept them.
	primary bool
	// served is told each time the link comes up.
	served   func()
	logger   *slog.Logger
	client   linkSender
	reporter *link.Reporter

	credentials *credentialBroker
	spawns      *spawnBroker
	// httpClient pulls parked files; nil is a default client (link_files.go).
	httpClient *http.Client
	// bootToken mints the assertion a file pull carries.
	bootToken func(ctx context.Context) (string, error)

	// life is the account's context, not a link's. Session commands run on it: a
	// link that drops mid-clone must not take the clone with it, and a stop
	// queued behind a create must not run on a socket that is already gone.
	// Outcomes travel through the reporter, which resends them on the next link.
	//
	// It ends only when the account's parts stop (stopCommands), with the
	// daemon or because the host is unpaired: no command runs for a host that
	// is no longer one.
	life    context.Context
	endLife context.CancelFunc
	// lanes orders each session's commands off the read loop.
	lanes *lanes

	// devices is the session's device context (devices/adapters/linkhandler); nil is a
	// host that offers none, and its hello does not name the capability.
	devices *devapp.Service
	// ports is the session's listening ports (ports/adapters/linkhandler); nil
	// is a platform the runner cannot read them on.
	ports *portsapp.Service
	// desktop is the host's own screen (desktop/adapters/linkhandler); nil is
	// a runner built without it, whose hello does not name the capability.
	desktop *desktopapp.Service
	// desktopRecheck is how often an open desktop reads the host owner's
	// choice again; zero is the desktop handler's default.
	desktopRecheck time.Duration
	// desktopPointerEvery is how often a watched desktop reads the host's
	// pointer; zero is the desktop handler's default.
	desktopPointerEvery time.Duration
	// routes are the contexts that take their own messages off the link
	// (link_routes.go), in the order their capabilities are named.
	routes      []link.Route
	routeByType map[string]link.Route
	// cloudStarts holds the sessions whose cloud start (`claude --cloud`, a
	// Codex cloud thread) is running or done (link_cloud.go), so a create sent
	// again does not start a second.
	cloudStarts sync.Map
	// codexReporting holds, by session, the Codex status whose event waits on
	// the control plane's ack (link_cloud_codex.go), so a poll in between does
	// not send it twice.
	codexReporting sync.Map

	// streams are the open attachments (terminals, port tunnels, device
	// screens) and the link they belong to.
	streams link.Streams

	mu sync.Mutex
	// decided holds the sessions whose stop the control plane ordered: the
	// API already wrote that entry, so the observation it causes is not
	// reported a second time. A stop the host sees on its own — tmux gone
	// after a reboot — is still its to report.
	decided map[string]bool
}

// newRunID mints the id every event key of this process starts with.
func newRunID() (string, error) {
	raw := make([]byte, 6)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return "run-" + hex.EncodeToString(raw), nil
}

// linkLoop keeps one account's control-plane link open for as long as ctx
// lives: one per identity, each dialling, authenticating and reconnecting on
// its own, each sending and taking its own account's sessions only.
func (a *App) linkLoop(ctx context.Context, logger *slog.Logger, identity pairdomain.Identity, pairing *pairapp.Service, primary bool) {
	runID, err := newRunID()
	if err != nil {
		logger.Error("could not mint a run id; the link stays down", slog.Any("error", err))
		return
	}
	logger = logger.With(slog.String("host", identity.HostID), slog.String("account", identity.Account()))
	// Not ctx's own: a command is cancelled once the link has closed
	// (stopCommands), so a create cut short by a restart is not reported to
	// the console as failed when the next runner is to finish it.
	life, endLife := context.WithCancel(context.WithoutCancel(ctx))
	defer endLife()
	handler := &linkHandler{
		app: a, identity: identity, logger: logger, pairing: pairing, primary: primary,
		decided:   map[string]bool{},
		bootToken: pairing.BootToken, life: life, endLife: endLife, lanes: newLanes(),
		devices: a.Devices,
		ports:   a.Ports,
		desktop: a.Desktop,
		served:  a.linkServed,
	}
	view := handler.view()
	// Set once the control plane unpaired this host: whether it asked for the
	// machine to be cleaned up too.
	var wipeAsked *bool
	client, err := link.New(link.Options{
		ControlPlaneURL: identity.ControlPlaneURL,
		Token:           pairing.BootToken,
		Fingerprint:     identity.Fingerprint,
		Handler:         handler,
		UserAgent:       "oppenheimer-runner/" + a.Version,
		Logger:          logger,
		// Unpaired is terminal. Recorded in the identity so the next boot does
		// not dial either and `runner status` can say why the host is quiet.
		OnUnpaired: func(wipe bool) {
			if _, err := pairing.MarkRevoked(); err != nil {
				logger.Error("could not record that this host was unpaired", slog.Any("error", err))
			}
			wipeAsked = &wipe
		},
	})
	if err != nil {
		logger.Error("the link cannot be built", slog.Any("error", err))
		return
	}
	handler.client = client
	handler.reporter = link.NewReporter(runID, client, logger)
	handler.reporter.OnlyFor(handler.carries)
	handler.credentials = newCredentialBroker(client, pairing.Unseal, view.Get)
	handler.spawns = newSpawnBroker(client)
	a.links.add(identity.Account(), handler)
	defer a.links.remove(identity.Account(), handler)
	a.Sessions.SetPublisher(a.links)
	if a.Children != nil {
		a.Children.SetSpawner(a.links)
	}
	handler.startTerminal(direct.NewAnswerer(direct.Options{Logger: logger, Prove: func(transcript []byte) ([]byte, []byte, error) {
		return pairing.ProveDirect(transcript)
	}}))
	handler.startHost()
	handler.startSessionReads()
	handler.startDevices()
	handler.startPorts()
	handler.startDesktop()
	whatsApp, telegram := handler.startWhatsApp(logger), handler.startTelegram(logger)
	account := lifecycle.New(logger, linkStopBudget)
	account.Add(
		whatsApp,
		telegram,
		lifecycle.Part{Name: "commands", Stop: handler.stopCommands},
		lifecycle.Part{Name: "codex cloud", Run: func(ctx context.Context) error {
			handler.watchCodexCloud(ctx)
			return nil
		}},
		lifecycle.Part{Name: "event resends", Run: func(ctx context.Context) error {
			handler.retryEvents(ctx)
			return nil
		}},
		// The link ends when this account is asked to stop or the host was
		// unpaired, and nothing above it has a use without it.
		lifecycle.Part{Name: "link", Critical: true, Run: func(ctx context.Context) error {
			if err := client.Run(ctx); !errors.Is(err, link.ErrUnpaired) {
				return err
			}
			return nil
		}},
	)
	if err := account.Run(ctx); err != nil {
		logger.Error("this account's link did not stop cleanly", slog.Any("error", err))
	}
	// A lost or ended link leaves sessions running in tmux: ending someone's
	// work is not a side effect of losing the control plane. Unpaired is the
	// exception, because it is a decision.
	if wipeAsked != nil {
		handler.unpaired(ctx, *wipeAsked)
	}
}

// linkStopBudget bounds how long one account's link takes to stop, and
// commandsDrain how much of it the commands still running get once they are
// cancelled.
const (
	linkStopBudget = 12 * time.Second
	commandsDrain  = 5 * time.Second
)

// stopCommands cancels the commands running for this account and waits for
// them, so none is left halfway when the process or the link goes.
func (h *linkHandler) stopCommands(context.Context) error {
	h.endLife()
	if !h.lanes.close(commandsDrain) {
		return fmt.Errorf("commands were still running after %s", commandsDrain)
	}
	return nil
}

// view is this account's sessions (sessionsapp.AccountSessions): every
// writer on the link reads it, and nothing on the link reads the whole
// service.
func (h *linkHandler) view() *sessionsapp.AccountSessions {
	h.viewOnce.Do(func() {
		if h.sessions == nil {
			h.sessions = h.app.Sessions.ForAccount(h.account(), h.foreign)
		}
	})
	return h.sessions
}

// foreign is the view's assertion firing: a session of another account
// reached this account's link, and was refused. It is a bug wherever it
// comes from, so it is logged as one.
func (h *linkHandler) foreign(session sessionsdomain.Session) {
	h.logger.Error("refused a session of another account on this account's link",
		slog.String("session", session.ID), slog.String("owner", session.Owner), slog.String("link", h.account()))
}

// carries is what the reporter sends for: a session the control plane
// knows that is not another account's. A session this machine holds for
// another account trips the view's assertion; a cloud session the ledger
// records for another account is refused the same way.
func (h *linkHandler) carries(sessionID string) bool {
	if !sessionsdomain.KnownToControlPlane(sessionID) {
		return false
	}
	if h.app == nil || h.app.Sessions == nil {
		return true
	}
	if session, err := h.app.Sessions.Get(sessionID); err == nil {
		return h.view().Admit(session) == nil
	}
	if owner, ok := h.cloudOwner(sessionID); ok && owner != h.account() {
		h.logger.Error("refused a cloud session of another account on this account's link",
			slog.String("session", sessionID), slog.String("owner", owner))
		return false
	}
	return true
}

// heldElsewhere reports a session id this machine holds for another
// account: the gate every command on the link passes first.
func (h *linkHandler) heldElsewhere(sessionID string) bool {
	if h.app == nil || h.app.Sessions == nil {
		return false
	}
	if _, err := h.app.Sessions.Get(sessionID); err == nil {
		return h.view().HeldElsewhere(sessionID)
	}
	owner, ok := h.cloudOwner(sessionID)
	return ok && owner != h.account()
}

// cloudOwner is the account whose link started sessionID's cloud session.
func (h *linkHandler) cloudOwner(sessionID string) (string, bool) {
	if h.app.Paths.Home == "" {
		return "", false
	}
	return newCloudLedger(h.app.Paths.State()).owner(sessionID)
}

// unpairedDrain bounds how long an unpaired host waits for the commands it
// was running to return before it stops its sessions anyway.
const unpairedDrain = 30 * time.Second

// unpairedRetry is how long an unpaired host waits before trying again to stop
// a session it could not; it doubles up to unpairedRetryMax. A var so a test
// need not wait a real second.
var (
	unpairedRetry    = time.Second
	unpairedRetryMax = time.Minute
)

// unpaired is a person removing this host, and removing a host stops the
// sessions on it: the control plane has already recorded each one
// stopped, and an agent left running would work where no console can see it.
// Stopping keeps every checkout on disk — it is not a close — unless the
// owner also asked for the machine to be cleaned up (wipe): then every
// session is closed too, its worktree and folder removed, nothing pushed.
//
// The order is the point. Commands in flight are cancelled and the lanes
// closed and drained first, so a create still cloning cannot start its tmux
// session after the stop has already looked; then every session goes. A
// create that got as far as tmux before the cancel is ended by the same stop.
//
// There is no second verdict to try again on, so a stop that fails is retried
// for as long as the daemon lives — which, unpaired, is quietly, until the
// service manager stops it.
func (h *linkHandler) unpaired(ctx context.Context, wipe bool) {
	if h.endLife != nil {
		h.endLife()
	}
	if !h.lanes.close(unpairedDrain) {
		h.logger.Warn("commands were still running when this host was unpaired; stopping its sessions anyway")
	}
	// This account's sessions only: the machine's other accounts are hosts
	// of their own, still paired.
	end, verb := h.view().EndAll, "stopped"
	if wipe {
		end, verb = h.view().WipeAll, "closed and removed"
	}
	wait := unpairedRetry
	for {
		ended, err := end(context.WithoutCancel(ctx))
		if len(ended) > 0 {
			h.logger.Info(verb+" the sessions of this unpaired host", slog.Any("sessions", ended))
		}
		if err == nil {
			return
		}
		h.logger.Error("could not end every session of this unpaired host; trying again",
			slog.Any("error", err), slog.Duration("in", wait))
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		wait = min(wait*2, unpairedRetryMax)
	}
}

// link.Handler

func (h *linkHandler) Hello(ctx context.Context) (link.Hello, error) {
	facts, err := h.app.Host.Collect(ctx)
	if err != nil {
		return link.Hello{}, err
	}
	return link.Hello{
		RunnerVersion: h.app.Version,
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
		link.CapabilityComputerUse, link.CapabilityBrowserUse, link.CapabilityBrowserVerified, link.CapabilityHostSettings, link.CapabilityHostRemoteControl, link.CapabilityHostPreferences,
		link.CapabilitySessionWindowsList, link.CapabilitySessionWindowAgent, link.CapabilitySessionChangesRead,
	}
	for _, r := range h.routes {
		named = append(named, r.Capabilities()...)
	}
	return named
}

func (h *linkHandler) Heartbeat(ctx context.Context) (link.Heartbeat, error) {
	facts, err := h.app.Host.Collect(ctx)
	if err != nil {
		return link.Heartbeat{}, err
	}
	return h.heartbeatFrom(facts), nil
}

func (h *linkHandler) heartbeatFrom(facts hostdomain.Facts) link.Heartbeat {
	// The channel is the machine's, kept by its first identity.
	channel := h.identity.Channel
	if h.app != nil && h.app.Pairing != nil {
		if machine, err := h.app.Pairing.Identity(); err == nil {
			channel = machine.Channel
		}
	}
	return link.Heartbeat{
		SentAt:   time.Now().UTC(),
		Channel:  string(channel),
		Host:     h.accountFacts(facts),
		Load:     link.Load{LoadAverage1m: loadAverage(), MemoryAvailableBytes: system.AvailableMemory()},
		Sessions: h.snapshots(),
	}
}

func (h *linkHandler) Connected(_ context.Context, epoch uint64) {
	h.streams.Connected(epoch)
	if h.served != nil {
		h.served()
	}
	// Whatever was not acked before the drop is sent again; the keys make the
	// resend free on the other side.
	h.reporter.Resend()
	for _, r := range h.routes {
		r.LinkUp()
	}
}

func (h *linkHandler) Disconnected(uint64) {
	// The control plane drained its attachment table when the socket went, so
	// every PTY here is streaming to nobody: close them, and the browsers
	// reattach through the next epoch with fresh ids.
	for _, st := range h.streams.Disconnected() {
		st.Stop()
	}
}

// Frame is a browser's bytes for an attachment, which the stream open under
// its id takes: a terminal's keystrokes, a tunnel's connection.
func (h *linkHandler) Frame(_ context.Context, attachmentID uint32, bytes []byte) {
	if sink, ok := h.streams.Get(attachmentID).(link.FrameSink); ok {
		sink.Frame(bytes)
	}
}

// Message runs on the link's read loop and never waits: anything slower than
// a map lookup or an ioctl goes to a lane, on the daemon's context. The read
// loop is what takes the pongs, so a message handled here that blocked would
// take the link down with it.
func (h *linkHandler) Message(_ context.Context, msg link.Message) {
	if h.refusedForAccount(msg) {
		return
	}
	switch msg.Type {
	case "events.ack":
		var ack link.EventsAck
		if msg.Decode(&ack) == nil {
			h.reporter.Ack(ack)
		}
	case "command.failed":
		var failed link.CommandFailed
		if msg.Decode(&failed) == nil {
			// The only commands this runner issues are credential asks and
			// spawns; a failure naming one of them is that ask's answer.
			if !h.credentials.Refuse(failed.CommandID, fmt.Errorf("%s: %s", failed.Code, failed.Detail)) &&
				!h.spawns.Refuse(failed.CommandID, failed.Code, failed.Detail) {
				h.logger.Warn("command.failed for an unknown command", slog.String("command", failed.CommandID))
			}
		}
	case "hint":
		var hint link.Hint
		if msg.Decode(&hint) == nil {
			h.logger.Warn("hint from the control plane", slog.String("kind", hint.Kind), slog.String("detail", hint.Detail))
			if hint.Kind == "update_required" && h.app.Updates != nil {
				h.app.Updates.NoteRefused()
			}
		}
	case "session.create":
		var m link.SessionCreate
		if msg.Decode(&m) == nil {
			h.lanes.run(m.SessionID, func() { h.create(h.life, m) })
		}
	case "session.image":
		var m link.SessionImage
		if msg.Decode(&m) == nil {
			h.lanes.run(m.SessionID, func() { h.file(h.life, m) })
		}
	case link.TypeSessionWatch:
		var m link.SessionWatch
		if msg.Decode(&m) == nil {
			// On the session's lane, so a watch sent right after its create
			// finds the session the create made.
			h.lanes.run(m.SessionID, func() { h.watch(m) })
		}
	case link.TypeSessionUnwatch:
		var m link.SessionUnwatch
		if msg.Decode(&m) == nil {
			h.lanes.run(m.SessionID, func() { h.view().Unwatch(m.SessionID, m.WatchID) })
		}
	case link.TypeSessionWindowsList:
		var m link.SessionWindowsList
		if msg.Decode(&m) == nil {
			// On the session's lane, so a listing sent right after an open
			// sees the window it made.
			h.lanes.run(m.SessionID, func() { h.windows(h.life, m.CommandID, m.SessionID, 0) })
		}
	case "session.stop", "session.restart", "session.close", "session.window.open", "session.window.close":
		if m, ok := decodeLifecycle(msg); ok {
			h.lanes.run(m.SessionID, func() { h.lifecycle(h.life, m) })
		}
	case link.TypeAttachmentCredit:
		var m link.AttachmentCredit
		if msg.Decode(&m) == nil {
			// Credit belongs to no one context: a terminal, a port's tunnel
			// and a device's screen are all paced by it, like Frame above.
			h.streams.Credit(m.AttachmentID, m.Bytes)
		}
	case "credentials.grant":
		var m link.CredentialsGrant
		if msg.Decode(&m) == nil {
			h.credentials.Grant(m)
		}
	case "session.spawned":
		var m link.SessionSpawned
		if msg.Decode(&m) == nil {
			h.spawns.Spawned(m)
		}
	case "credentials.revoke":
		var m link.CredentialsRevoke
		if msg.Decode(&m) == nil {
			h.credentials.Revoke(m.SessionID, m.CheckoutID)
		}
	case "host.preflight":
		var m link.HostPreflight
		if msg.Decode(&m) == nil {
			h.lanes.run(laneHostPreflight, func() { h.preflight(h.life, m.CommandID) })
		}
	case "repository.prepare":
		var m link.RepositoryPrepare
		if msg.Decode(&m) == nil {
			// One lane per store, a repository in a workspace: a second pick
			// of the same one waits for the first rather than racing it, and
			// other stores and every session go on meanwhile.
			h.lanes.run(laneRepoPrepare+m.WorkspaceID+"/"+m.RepositoryFullName, func() { h.prepareRepository(h.life, m) })
		}
	case link.TypeSharedPreviewGet:
		var m link.SharedPreviewGet
		if msg.Decode(&m) == nil {
			h.lanes.run(laneSharedPreview, func() { h.sharedPreview(m) })
		}
	case "host.update":
		var m link.HostUpdate
		if msg.Decode(&m) == nil {
			// On the daemon's context, not the link's: a download that
			// outlives the link it was asked on still finishes. A failure goes
			// out on whatever link is up when it returns; one that returns
			// between links is only logged, as a create's is.
			h.lanes.run(laneHostUpdate, func() { h.update(h.life, m) })
		}
	default:
		if r, ok := h.routeByType[msg.Type]; ok {
			r.Handle(msg)
			return
		}
		h.logger.Warn("unknown message from the control plane", slog.String("type", msg.Type))
	}
}

// addressed is the part of every command that names a session.
type addressed struct {
	CommandID string `json:"commandId"`
	SessionID string `json:"sessionId"`
}

// refusedForAccount is the gate in front of every route: a command that
// names a session this machine holds for another account is refused here,
// as an id this host does not know, before any route or lane sees it. The
// link a command arrives on is its account; no command carries one.
func (h *linkHandler) refusedForAccount(msg link.Message) bool {
	var m addressed
	if msg.Decode(&m) != nil || m.SessionID == "" || !h.heldElsewhere(m.SessionID) {
		return false
	}
	h.logger.Error("refused a command for a session of another account",
		slog.String("type", msg.Type), slog.String("session", m.SessionID))
	if m.CommandID != "" {
		h.fail(m.CommandID, sessionsdomain.ErrNotFound.WithDetail("no session %q on this host", m.SessionID))
	}
	return true
}

// retryEvents offers the link, for as long as the daemon lives, the event
// batches it refused while it stayed up; a reconnect resends on its own.
func (h *linkHandler) retryEvents(ctx context.Context) {
	ticker := time.NewTicker(eventRetry)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			h.reporter.Retry()
		}
	}
}

// sessions.Publisher

// SessionChanged is the session service's publisher: an observed state is a
// log entry the control plane folds the sidebar dot from.
func (h *linkHandler) SessionChanged(session sessionsdomain.Session) {
	if h.reporter == nil {
		return
	}
	switch session.State {
	case sessionsdomain.StateStopped:
		h.mu.Lock()
		ordered := h.decided[session.ID]
		delete(h.decided, session.ID)
		h.mu.Unlock()
		if ordered {
			// One action, one entry: the control plane recorded the stop it ordered.
			return
		}
		h.reporter.Append(session.ID, "session.stopped", map[string]any{"source": "host"})
	case sessionsdomain.StateClosed:
		h.reporter.Append(session.ID, "session.closed", map[string]any{"dirty": session.Dirty})
	default:
		payload := map[string]any{"state": observedOf(session.State)}
		if session.LoginURL != "" {
			payload["loginUrl"] = session.LoginURL
		}
		if program := programPayload(session.Program); program != nil {
			payload["program"] = program
		}
		h.reporter.Append(session.ID, "agent.observed", payload)
	}
}

// FirstPrompt is the session service's publisher for the first message
// of a session launched with no task, read off the agent's transcript, which
// the control plane names the session from. The reporter keeps
// the event until the control plane acks it, so a link that is down only
// delays it, and reported is called on that ack.
func (h *linkHandler) FirstPrompt(session sessionsdomain.Session, text string, reported func()) bool {
	if h.reporter == nil {
		return false
	}
	h.reporter.AppendSettled(session.ID, "prompt.first", map[string]any{"text": text}, reported)
	return true
}

// DecisionChanged is the session service's publisher for what an agent waits
// on the person for: `agent.decision` with the decision,
// or null once it cleared. A question too large for an event's payload is cut
// down (descriptions first) until it fits; one that never does is reported as
// none rather than as an event the control plane would refuse.
func (h *linkHandler) DecisionChanged(session sessionsdomain.Session, decision *sessionsdomain.Decision) {
	if h.reporter == nil {
		return
	}
	h.reporter.Append(session.ID, sessionsdomain.AgentDecisionKind, sessionsdomain.AgentDecisionPayload{Decision: fitDecision(decision)})
}

// Notified is the session service's notifier: `agent.notified` with the
// line an agent sent the person, which the control plane keeps on the
// session for the Inbox.
func (h *linkHandler) Notified(sessionID string, notice sessionsdomain.Notice) {
	if h.reporter == nil {
		return
	}
	h.reporter.Append(sessionID, sessionsdomain.AgentNotifiedKind, notice)
}

// UsageReported is the session service's usage reporter: `usage.reported`
// with running totals of the session's tokens, tool calls and plan limits.
// The reporter keeps the event until the control plane acks it, and
// reported is called on that ack.
func (h *linkHandler) UsageReported(sessionID string, payload sessionsdomain.UsageReportedPayload, reported func()) {
	if h.reporter == nil {
		return
	}
	h.reporter.AppendSettled(sessionID, sessionsdomain.UsageReportedKind, payload, reported)
}

// PullWatched is the session service's pull watcher: `pull.watched` with the
// pull request a session's agent wants to be woken by, or no longer does.
func (h *linkHandler) PullWatched(sessionID string, watch sessionsdomain.PullWatch) {
	if h.reporter == nil {
		return
	}
	h.reporter.Append(sessionID, sessionsdomain.PullWatchedKind, watch)
}

// WakeRequested is the session service's waker: `wake.requested` with when
// to wake the session's agent and what to tell it then.
func (h *linkHandler) WakeRequested(sessionID string, wake sessionsdomain.WakeRequest) {
	if h.reporter == nil {
		return
	}
	h.reporter.Append(sessionID, sessionsdomain.WakeRequestedKind, wake)
}

// TerminalMatched is the session service's publisher for a terminal watch's
// report: `terminal.matched` with the watch and how many lines it has counted.
// The matched text is never in it, nor in the log: it does not leave the host.
func (h *linkHandler) TerminalMatched(sessionID, watchID string, count int) {
	if h.reporter == nil {
		return
	}
	h.reporter.Append(sessionID, sessionsdomain.TerminalMatchedKind, map[string]any{"watchId": watchID, "count": count})
}

// watch starts a terminal watch; a refusal (an invalid pattern, a session
// this host does not know) answers command.failed.
func (h *linkHandler) watch(m link.SessionWatch) {
	if err := h.view().Watch(m.SessionID, m.WatchID, m.Pattern, m.Count); err != nil {
		h.fail(m.CommandID, err)
	}
}

// fitDecision is decision cut until its payload fits an event, or nil.
func fitDecision(decision *sessionsdomain.Decision) *sessionsdomain.Decision {
	if decision == nil {
		return nil
	}
	fitted := *decision
	for {
		body, err := json.Marshal(sessionsdomain.AgentDecisionPayload{Decision: &fitted})
		if err == nil && len(body) <= link.MaxEventPayloadBytes {
			return &fitted
		}
		var cut bool
		if fitted, cut = fitted.Shrink(); !cut {
			return nil
		}
	}
}

func (h *linkHandler) fail(commandID string, err error) {
	code, detail := "RUNNER_000", err.Error()
	if pe := problem.From(err); pe != nil && pe.Code != "" {
		code = pe.Code
		if pe.Detail != "" {
			detail = pe.Detail
		}
	}
	h.logger.Warn("command failed", slog.String("command", commandID), slog.String("code", code), slog.String("detail", detail))
	_ = h.client.Send(link.CommandFailed{Type: "command.failed", CommandID: commandID, Code: code, Detail: truncate(detail, 500)})
}

func failurePayload(err error) map[string]any {
	payload := map[string]any{"detail": truncate(err.Error(), 500)}
	if pe := problem.From(err); pe != nil && pe.Code != "" {
		payload["code"] = pe.Code
	}
	return payload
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

// programPayload is the agent's own word (OSC 7501) as `agent.observed`
// carries it beside the state: the word itself, which keeps an `error` the
// state folds into `done`, why it is blocked, how far along it is and what
// it says. Nil when the state came from the screen.
func programPayload(p *sessionsdomain.ProgramStatus) map[string]any {
	if p == nil {
		return nil
	}
	out := map[string]any{"state": p.State}
	if p.Kind != "" {
		out["kind"] = p.Kind
	}
	if p.Progress != nil {
		out["progress"] = *p.Progress
	}
	if p.Message != "" {
		out["message"] = p.Message
	}
	if p.Title != "" {
		out["title"] = p.Title
	}
	return out
}

// observedOf maps the runner's states onto the five the log's
// `agent.observed` takes; `starting` reads as `unknown`.
func observedOf(state sessionsdomain.State) string {
	switch state {
	case sessionsdomain.StateWorking, sessionsdomain.StateBlocked, sessionsdomain.StateIdle, sessionsdomain.StateDone:
		return string(state)
	default:
		return "unknown"
	}
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n]
}

// accountFacts is the host's facts as this link's account sees them: the
// claude.ai account its sessions' Claude Code is signed in as, read in the
// account's own Claude Code home when it has one.
func (h *linkHandler) accountFacts(facts hostdomain.Facts) hostdomain.Facts {
	if h.app == nil || h.app.Homes == nil {
		return facts
	}
	if home := h.app.Homes.Home(h.account(), sessionsdomain.AgentClaude); home != "" {
		facts.ClaudeAccount = system.ClaudeAccount(filepath.Join(home, ".claude.json"))
	}
	return facts
}

// unseal opens what the control plane sealed to this link's identity.
func (h *linkHandler) unseal(sealed []byte) ([]byte, error) {
	if h.pairing == nil {
		return nil, pairdomain.ErrKeyStore.WithDetail("this link has no identity to open sealed credentials with")
	}
	return h.pairing.Unseal(sealed)
}
