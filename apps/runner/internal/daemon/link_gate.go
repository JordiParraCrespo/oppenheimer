package daemon

import (
	"log/slog"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// view is this account's sessions (sessionsapp.AccountSessions): every
// writer on the link reads it, and nothing on the link reads the whole
// service.
func (h *linkHandler) view() *sessionsapp.AccountSessions {
	h.viewOnce.Do(func() {
		if h.sessions == nil {
			h.sessions = h.daemon.Sessions.ForAccount(h.account(), h.foreign)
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
	if h.daemon == nil || h.daemon.Sessions == nil {
		return true
	}
	if session, err := h.daemon.Sessions.Get(sessionID); err == nil {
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
	if h.daemon == nil || h.daemon.Sessions == nil {
		return false
	}
	if _, err := h.daemon.Sessions.Get(sessionID); err == nil {
		return h.view().HeldElsewhere(sessionID)
	}
	owner, ok := h.cloudOwner(sessionID)
	return ok && owner != h.account()
}

// cloudOwner is the account whose link started sessionID's cloud session.
func (h *linkHandler) cloudOwner(sessionID string) (string, bool) {
	if h.daemon.Paths.Home == "" {
		return "", false
	}
	return sessions.NewCloudLedger(h.daemon.Paths.State()).Owner(sessionID)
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
