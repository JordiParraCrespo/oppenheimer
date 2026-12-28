package daemon

import (
	"context"
	"maps"
	"slices"
	"sync"

	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	upddomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
)

// accountLinks is the daemon's links, one per paired account, and the
// sessions service's one publisher: each thing a session reports goes to
// the link of the account the session belongs to, and nowhere else. A
// session whose account has no link up (its identity unpaired, a session
// an older runner made that no account claimed) reports to nobody.
type accountLinks struct {
	sessions *sessionsapp.Service

	mu    sync.Mutex
	links map[string]*linkHandler
}

var (
	_ sessionsapp.Publisher     = (*accountLinks)(nil)
	_ sessionsapp.Notifier      = (*accountLinks)(nil)
	_ sessionsapp.FileSharer    = (*accountLinks)(nil)
	_ sessionsapp.PullWatcher   = (*accountLinks)(nil)
	_ sessionsapp.UsageReporter = (*accountLinks)(nil)
	_ sessionsapp.Waker         = (*accountLinks)(nil)
	_ sessionsapp.Spawner       = (*accountLinks)(nil)
)

func newAccountLinks(sessions *sessionsapp.Service) *accountLinks {
	return &accountLinks{sessions: sessions, links: map[string]*linkHandler{}}
}

func (l *accountLinks) add(account string, h *linkHandler) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.links[account] = h
}

// remove forgets account's link, if h is still the one held for it.
func (l *accountLinks) remove(account string, h *linkHandler) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.links[account] == h {
		delete(l.links, account)
	}
}

func (l *accountLinks) get(account string) *linkHandler {
	if l == nil || account == "" {
		return nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.links[account]
}

// all is every account's link.
func (l *accountLinks) all() []*linkHandler {
	if l == nil {
		return nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	return slices.Collect(maps.Values(l.links))
}

// commandsUnderWay counts the lanes at work on every link. The runner's own
// update is left out: it would wait for itself.
func (l *accountLinks) commandsUnderWay() int {
	n := 0
	for _, h := range l.all() {
		if h.lanes != nil {
			n += h.lanes.busy(laneHostUpdate)
		}
	}
	return n
}

// reached is how this version gets on with the control plane, wanted being
// whether any account should have a link. It is reached once any account's
// link has held and did not fail since, or with no account to have one for.
// failing is every link failing on this version's own account, again and
// again, and away every link's last try ended by something else. A link that
// is wanted and missing is none of the three: something is wrong here before a
// link is even tried.
func (l *accountLinks) reached(wanted bool) (reached, failing, away bool) {
	links := l.all()
	failing, away = len(links) > 0, len(links) > 0
	for _, h := range links {
		client, ok := h.client.(linkHealth)
		if !ok {
			continue
		}
		state := client.State()
		if state.Held && state.Faults == 0 {
			return true, false, false
		}
		failing = failing && state.Faults >= upddomain.MaxLinkFaults
		away = away && state.Faults == 0 && state.Err != nil && !state.Stalled
	}
	return !wanted, failing, away
}

// progress is what every link's client did so far, and whether one is served.
func (l *accountLinks) progress() (steps uint64, serving bool) {
	for _, h := range l.all() {
		if client, ok := h.client.(linkHealth); ok {
			n, up := client.Progress()
			steps, serving = steps+n, serving || up
		}
	}
	return steps, serving
}

// of is the link of the account session belongs to.
func (l *accountLinks) of(session sessionsdomain.Session) *linkHandler {
	return l.get(session.Owner)
}

// ofID is the link of the account the session id belongs to.
func (l *accountLinks) ofID(id string) *linkHandler {
	session, err := l.sessions.Get(id)
	if err != nil {
		return nil
	}
	return l.of(session)
}

// credentials answers the credential helper for a session: with the token
// its own account's link asks for, never another's.
func (l *accountLinks) credentials(ctx context.Context, sessionID, path string) (string, error) {
	h := l.ofID(sessionID)
	if h == nil || h.credentials == nil {
		return "", errNoCredential
	}
	return h.credentials.Get(ctx, sessionID, path)
}

// Spawn asks for a child on the link of the parent's account, so the child
// is that account's session; a parent whose account has no link up gets its
// child made here alone.
func (l *accountLinks) Spawn(ctx context.Context, ask sessionsapp.SpawnAsk) (string, error) {
	h := l.ofID(ask.Parent)
	if h == nil || h.spawns == nil {
		return "", sessionsapp.ErrSpawnUnanswered
	}
	return h.spawns.Spawn(ctx, ask)
}

func (l *accountLinks) SessionChanged(session sessionsdomain.Session) {
	if h := l.of(session); h != nil {
		h.SessionChanged(session)
	}
}

func (l *accountLinks) FirstPrompt(session sessionsdomain.Session, text string, reported func()) bool {
	if h := l.of(session); h != nil {
		return h.FirstPrompt(session, text, reported)
	}
	return false
}

func (l *accountLinks) DecisionChanged(session sessionsdomain.Session, decision *sessionsdomain.Decision) {
	if h := l.of(session); h != nil {
		h.DecisionChanged(session, decision)
	}
}

func (l *accountLinks) TerminalMatched(sessionID, watchID string, count int) {
	if h := l.ofID(sessionID); h != nil {
		h.TerminalMatched(sessionID, watchID, count)
	}
}

func (l *accountLinks) Notified(sessionID string, notice sessionsdomain.Notice) {
	if h := l.ofID(sessionID); h != nil {
		h.Notified(sessionID, notice)
	}
}

func (l *accountLinks) FileShared(sessionID string, file sessionsdomain.SharedFile) {
	if h := l.ofID(sessionID); h != nil {
		h.FileShared(sessionID, file)
	}
}

func (l *accountLinks) PullWatched(sessionID string, watch sessionsdomain.PullWatch) {
	if h := l.ofID(sessionID); h != nil {
		h.PullWatched(sessionID, watch)
	}
}

func (l *accountLinks) UsageReported(sessionID string, payload sessionsdomain.UsageReportedPayload, reported func()) {
	if h := l.ofID(sessionID); h != nil {
		h.UsageReported(sessionID, payload, reported)
	}
}

func (l *accountLinks) WakeRequested(sessionID string, wake sessionsdomain.WakeRequest) {
	if h := l.ofID(sessionID); h != nil {
		h.WakeRequested(sessionID, wake)
	}
}
