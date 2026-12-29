package daemon

import (
	"fmt"
	"log/slog"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// takes is what this handler does with the messages no context has a route
// for yet: the sessions' lifecycle, the host's upkeep and the link's own
// answers. Each command runs on the account's life rather than the link's, so
// one outlives the link it was asked on and answers on the next.
func (h *linkHandler) takes() []link.Take {
	return []link.Take{
		link.On(h.reporter.Ack),
		link.On(func(m link.CommandFailed) {
			// The only commands this runner issues are credential asks and
			// spawns; a failure naming one of them is that ask's answer.
			if !h.credentials.Refuse(m.CommandID, fmt.Errorf("%s: %s", m.Code, m.Detail)) &&
				!h.spawns.Refuse(m.CommandID, m.Code, m.Detail) {
				h.logger.Warn("command.failed for an unknown command", slog.String("command", m.CommandID))
			}
		}),
		link.On(func(m link.Hint) {
			h.logger.Warn("hint from the control plane", slog.String("kind", m.Kind), slog.String("detail", m.Detail))
			if m.Kind == link.HintUpdateRequired && h.daemon.Updates != nil {
				h.daemon.Updates.NoteRefused()
			}
		}),
		link.On(func(m link.CredentialsGrant) { h.credentials.Grant(m) }),
		link.On(func(m link.CredentialsRevoke) { h.credentials.Revoke(m.SessionID, m.CheckoutID) }),
		link.On(func(m link.SessionSpawned) { h.spawns.Spawned(m) }),
		// Credit belongs to no one context: a terminal, a port's tunnel and a
		// device's screen are all paced by it, like Frame.
		link.On(func(m link.AttachmentCredit) { h.streams.Credit(m.AttachmentID, m.Bytes) }),

		// A session's commands share its lane, so a watch, a listing or a stop
		// sent right after its create finds the session the create made.
		link.On(func(m link.SessionCreate) {
			h.run(m.SessionID, m, func() { h.create(h.life, m) })
		}),
		link.On(func(m link.SessionImage) {
			h.run(m.SessionID, m, func() { h.file(h.life, m) })
		}),
		link.On(func(m link.SessionWatch) {
			h.run(m.SessionID, m, func() { h.watch(m) })
		}),
		link.On(func(m link.SessionUnwatch) {
			h.run(m.SessionID, m, func() { h.view().Unwatch(m.SessionID, m.WatchID) })
		}),
		link.On(func(m link.SessionWindowsList) {
			h.run(m.SessionID, m, func() { h.windows(h.life, m.CommandID, m.SessionID, 0) })
		}),
		link.On(func(m link.SessionStop) {
			h.ending(m, func() error { return h.stop(h.life, m) })
		}),
		link.On(func(m link.SessionRestart) {
			h.command(m, func() error { return h.restart(h.life, m) })
		}),
		link.On(func(m link.SessionClose) {
			h.ending(m, func() error { return h.close(h.life, m) })
		}),
		link.On(func(m link.SessionWindowOpen) {
			h.command(m, func() error { return h.openWindow(h.life, m) })
		}),
		link.On(func(m link.SessionWindowClose) {
			h.command(m, func() error { return h.closeWindow(h.life, m) })
		}),

		link.On(func(m link.HostDiagnose) {
			// Beside the others and not on a lane: a check that hangs takes its
			// whole ten seconds, and a second page asking would wait for it.
			h.beside(m, func() { h.diagnose(h.life, m.CommandID) })
		}),
		// The host's own run each on a lane of theirs: a preflight must not
		// queue behind a download that can take minutes.
		link.On(func(m link.HostPreflight) {
			h.run(laneHostPreflight, m, func() { h.preflight(h.life, m.CommandID) })
		}),
		link.On(func(m link.HostUpdate) {
			h.run(laneHostUpdate, m, func() { h.update(h.life, m) })
		}),
		link.On(func(m link.RepositoryPrepare) {
			// One lane per store, a repository in a workspace: a second pick
			// of the same one waits for the first rather than racing it, and
			// other stores and every session go on meanwhile.
			h.run(laneRepoPrepare+m.WorkspaceID+"/"+m.RepositoryFullName, m, func() { h.prepareRepository(h.life, m) })
		}),
		link.On(func(m link.SharedPreviewGet) {
			h.run(laneSharedPreview, m, func() { h.sharedPreview(m) })
		}),
	}
}

// command runs do on its session's lane, and answers m as failed when it fails.
func (h *linkHandler) command(m link.Body, do func() error) {
	subject := link.SubjectOf(m)
	h.run(subject.SessionID, m, func() {
		if err := do(); err != nil {
			h.fail(subject.CommandID, err)
		}
	})
}

// ending is command for one that ends its session. It keeps its place in the
// lane, but the commands ahead of it hear of it now: a create stuck in a clone
// would otherwise have to finish a session nobody wants anymore.
func (h *linkHandler) ending(m link.Body, do func() error) {
	subject := link.SubjectOf(m)
	done := h.view().Ending(subject.SessionID)
	h.lanes.runOr(subject.SessionID, h.tracked(m, func() {
		defer done()
		if err := do(); err != nil {
			h.fail(subject.CommandID, err)
		}
	}), done)
}
