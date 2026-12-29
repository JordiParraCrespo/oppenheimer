package daemon

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/direct"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/lifecycle"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/wiretext"
)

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

// linkHealth is how a link's client stands, for the update gate and the watch
// on a stuck runner.
type linkHealth interface {
	State() link.State
	Progress() (steps uint64, serving bool)
}

var _ linkHealth = (*link.Client)(nil)

// linkHandler is what the link does to this host: the
// mapping from 01's messages onto the session service, and the routes it
// builds for the contexts that take their own (link_routes.go). It holds the
// link's one table of open streams, which those routes reach through their
// link.Port.
type linkHandler struct {
	daemon   *Daemon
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
	// commands writes the log line of each command (link_commands.go).
	commands commandLog

	// devices, ports and desktop are the machine's, which every account's link
	// serves. One the host does not offer is its module's zero value, and the
	// hello does not name its capability.
	devices devices.Module
	ports   ports.Module
	desktop desktop.Module
	// routes are the contexts that take their own messages off the link
	// (link_routes.go), in the order their capabilities are named.
	routes []link.Route
	// router holds what takes each message (messages).
	router  link.Router
	ownOnce sync.Once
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
func (d *Daemon) linkLoop(ctx context.Context, logger *slog.Logger, identity pairdomain.Identity, pairing *pairapp.Service, primary bool) {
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
		daemon: d, identity: identity, logger: logger, pairing: pairing, primary: primary,
		decided:   map[string]bool{},
		bootToken: pairing.BootToken, life: life, endLife: endLife, lanes: newLanes(),
		devices: d.devices,
		ports:   d.Ports,
		desktop: d.Desktop,
		served:  d.linkServed,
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
		UserAgent:       "oppenheimer-runner/" + d.Version,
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
	d.links.add(identity.Account(), handler)
	defer d.links.remove(identity.Account(), handler)
	d.Sessions.SetPublisher(d.links)
	if d.Children != nil {
		d.Children.SetSpawner(d.links)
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
	linkStopBudget = 10 * time.Second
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

// Message hands msg to what takes it, on the link's read loop, once the
// account gate let it through. One nobody could take is answered as failed, so
// the control plane says why instead of waiting it out.
func (h *linkHandler) Message(_ context.Context, msg link.Message) {
	defer h.survive(msg.Subject)
	if h.refusedForAccount(msg) {
		return
	}
	err := h.messages().Dispatch(msg)
	if err == nil {
		return
	}
	h.logger.Warn("a message from the control plane was not taken", slog.String("type", msg.Type), slog.Any("error", err))
	if commandID := msg.Subject().CommandID; !answersThisHost(msg.Type) && commandID != "" {
		h.fail(commandID, fmt.Errorf("%s: %w", msg.Type, err))
	}
}

// answersThisHost reports whether a message answers something this host asked.
// An answer is never answered: its command id is the ask's, or the running
// bot turn's, which a failure would end.
func answersThisHost(messageType string) bool {
	switch messageType {
	case link.TypeCommandFailed, link.TypeCredentialsGrant, link.TypeSessionSpawned,
		link.TypeBotToolListed, link.TypeBotToolResult:
		return true
	}
	return false
}

// messages is the link's one table of what takes each message: this
// handler's own, then each route's as it is registered.
func (h *linkHandler) messages() *link.Router {
	h.ownOnce.Do(func() { h.router.Add(h.takes()...) })
	return &h.router
}

// watch starts a terminal watch; a refusal (an invalid pattern, a session
// this host does not know) answers command.failed.
func (h *linkHandler) watch(m link.SessionWatch) {
	if err := h.view().Watch(m.SessionID, m.WatchID, m.Pattern, m.Count); err != nil {
		h.fail(m.CommandID, err)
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
	if !h.commands.failed(commandID, &problem.Error{Code: code, Detail: detail}) {
		h.logger.Warn("command failed", slog.String("command", commandID), slog.String("code", code), slog.String("detail", detail))
	}
	_ = h.client.Send(link.CommandFailed{Type: "command.failed", CommandID: commandID, Code: code, Detail: wiretext.Fit(detail, 500)})
}

func failurePayload(err error) map[string]any {
	payload := map[string]any{"detail": wiretext.Fit(err.Error(), 500)}
	if pe := problem.From(err); pe != nil && pe.Code != "" {
		payload["code"] = pe.Code
	}
	return payload
}

// unseal opens what the control plane sealed to this link's identity.
func (h *linkHandler) unseal(sealed []byte) ([]byte, error) {
	if h.pairing == nil {
		return nil, pairdomain.ErrKeyStore.WithDetail("this link has no identity to open sealed credentials with")
	}
	return h.pairing.Unseal(sealed)
}
