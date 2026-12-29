package app

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// AccountSessions is one account's sessions on a machine that several
// accounts paired: the only session source an identity's link is given, so
// nothing that link sends or acts on can name another account's session.
// Every read yields the account's sessions only; every command on a session
// first finds it among them, and one of another account is answered as not
// found, exactly as an id this host never held.
//
// A session of another account that reaches the view anyway (a writer
// handed one from elsewhere) is the bug this type exists to catch: Admit
// refuses it and calls Foreign, which the composition root logs as an error
// and a test fails on.
type AccountSessions struct {
	svc     *Service
	account string
	foreign func(domain.Session)
}

// ForAccount is account's view of the service. foreign, when not nil, hears
// every session of another account the view had to refuse.
func (s *Service) ForAccount(account string, foreign func(domain.Session)) *AccountSessions {
	return &AccountSessions{svc: s, account: account, foreign: foreign}
}

// Account is whose view this is.
func (v *AccountSessions) Account() string { return v.account }

// owns is the one test of whose a session is. Every paired account has an
// id, so the sessions no account owns are in no paired account's view; only
// a view of no account (a test's link, never a paired identity's) sees them.
func (v *AccountSessions) owns(session domain.Session) bool {
	return session.Owner == v.account
}

// Admit is nil for a session of this account, and refuses, loudly, one of
// another.
func (v *AccountSessions) Admit(session domain.Session) error {
	if v.owns(session) {
		return nil
	}
	if v.foreign != nil {
		v.foreign(session)
	}
	return domain.ErrNotFound.WithDetail("no session %q on this host", session.ID)
}

// Owns reports whether id is a session of this account, recorded or still
// being created.
func (v *AccountSessions) Owns(id string) bool {
	session, err := v.svc.Get(id)
	return err == nil && v.owns(session)
}

// HeldElsewhere reports whether id is a session this machine holds for
// another account: what a command arriving on this account's link must be
// refused for before any route sees it.
func (v *AccountSessions) HeldElsewhere(id string) bool {
	session, err := v.svc.Get(id)
	return err == nil && !v.owns(session)
}

// List is the account's sessions, newest first.
func (v *AccountSessions) List() []domain.Session {
	var out []domain.Session
	for _, session := range v.svc.List() {
		if v.owns(session) {
			out = append(out, session)
		}
	}
	return out
}

// Get is one of the account's sessions; another account's is not found.
func (v *AccountSessions) Get(id string) (domain.Session, error) {
	session, err := v.svc.Get(id)
	if err != nil {
		return domain.Session{}, err
	}
	if !v.owns(session) {
		return domain.Session{}, domain.ErrNotFound.WithDetail("no session %q on this host", id)
	}
	return session, nil
}

func (v *AccountSessions) check(id string) error {
	_, err := v.Get(id)
	return err
}

// Create makes a session of this account, whatever in.Owner said. A child
// is made only under a parent of this account: another account's session is
// not found, as it is everywhere else in the view.
func (v *AccountSessions) Create(ctx context.Context, in CreateInput) (domain.Session, error) {
	if in.Parent != "" && v.HeldElsewhere(in.Parent) {
		return domain.Session{}, domain.ErrNotFound.WithDetail("no session %q on this host", in.Parent)
	}
	in.Owner = v.account
	return v.svc.Create(ctx, in)
}

// Refresh is Service.Refresh on one of the account's sessions.
func (v *AccountSessions) Refresh(ctx context.Context, id string) (domain.Session, error) {
	if err := v.check(id); err != nil {
		return domain.Session{}, err
	}
	return v.svc.Refresh(ctx, id)
}

// Ending is Service.Ending for one of the account's sessions, or for one this
// host does not hold yet: its create may still be on its way here.
func (v *AccountSessions) Ending(id string) (done func()) {
	if owner, held := v.svc.ownerOf(id); held && owner != v.account {
		return func() {}
	}
	return v.svc.Ending(id)
}

// Stop is Service.Stop on one of the account's sessions, one whose create was
// not finished included.
func (v *AccountSessions) Stop(ctx context.Context, id string) (domain.Session, error) {
	if owner, held := v.svc.ownerOf(id); !held || owner != v.account {
		return domain.Session{}, domain.ErrNotFound.WithDetail("no session %q on this host", id)
	}
	return v.svc.Stop(ctx, id)
}

// Restart is Service.Restart on one of the account's sessions, one whose
// create was not finished included. An id this host holds no record of is
// refused, never answered closed: only a close may end a session's row.
func (v *AccountSessions) Restart(ctx context.Context, id string) (domain.Session, error) {
	if owner, held := v.svc.ownerOf(id); !held || owner != v.account {
		return domain.Session{}, domain.ErrNotFound.WithDetail("no session %q on this host", id)
	}
	return v.svc.Restart(ctx, id)
}

// Close is Service.Close on one of the account's sessions, or on an id this
// host holds no record of: the service answers that one closed, which is what
// resolves its row.
func (v *AccountSessions) Close(ctx context.Context, id string, in CloseInput) (domain.Session, error) {
	if owner, held := v.svc.ownerOf(id); held && owner != v.account {
		return domain.Session{}, domain.ErrNotFound.WithDetail("no session %q on this host", id)
	}
	return v.svc.closeFor(ctx, id, v.account, in)
}

// HoldsFiles reports whether the files a create for id came with are on this
// host already: with the session, or with a create of it that was not
// finished. The control plane hands each over once, so they are not asked for
// again.
func (v *AccountSessions) HoldsFiles(id string) bool {
	if _, err := v.Get(id); err == nil {
		return true
	}
	left, ok := v.svc.leftUnfinished(id)
	return ok && v.owns(left) && len(left.Unfinished.Files) > 0
}

// OpenWindow is Service.OpenWindow on one of the account's sessions.
func (v *AccountSessions) OpenWindow(ctx context.Context, id string, in WindowInput) (domain.Window, error) {
	if err := v.check(id); err != nil {
		return domain.Window{}, err
	}
	return v.svc.OpenWindow(ctx, id, in)
}

// CloseWindow is Service.CloseWindow on one of the account's sessions.
func (v *AccountSessions) CloseWindow(ctx context.Context, id string, index int) error {
	if err := v.check(id); err != nil {
		return err
	}
	return v.svc.CloseWindow(ctx, id, index)
}

// Windows is Service.Windows on one of the account's sessions.
func (v *AccountSessions) Windows(ctx context.Context, id string) ([]domain.Window, error) {
	if err := v.check(id); err != nil {
		return nil, err
	}
	return v.svc.Windows(ctx, id)
}

// Attach is Service.Attach on one of the account's sessions.
func (v *AccountSessions) Attach(ctx context.Context, id string, window int, size Size, readOnly bool) (Attachment, error) {
	if err := v.check(id); err != nil {
		return nil, err
	}
	return v.svc.Attach(ctx, id, window, size, readOnly)
}

// WindowOpen is Service.WindowOpen on one of the account's sessions.
func (v *AccountSessions) WindowOpen(ctx context.Context, id string, window int) bool {
	return v.check(id) == nil && v.svc.WindowOpen(ctx, id, window)
}

// Send is Service.Send on one of the account's sessions.
func (v *AccountSessions) Send(ctx context.Context, id string, window int, keys string) error {
	if err := v.check(id); err != nil {
		return err
	}
	return v.svc.Send(ctx, id, window, keys)
}

// PasteFile is Service.PasteFile on one of the account's sessions.
func (v *AccountSessions) PasteFile(ctx context.Context, id string, window int, commandID, mediaType string, data []byte) (string, error) {
	if err := v.check(id); err != nil {
		return "", err
	}
	return v.svc.PasteFile(ctx, id, window, commandID, mediaType, data)
}

// Drive is Service.Drive on one of the account's sessions.
func (v *AccountSessions) Drive(ctx context.Context, id string, req DriveRequest) (DriveResult, error) {
	if err := v.check(id); err != nil {
		return DriveResult{}, err
	}
	return v.svc.Drive(ctx, id, req)
}

// Scrollback is Service.Scrollback on one of the account's sessions.
func (v *AccountSessions) Scrollback(ctx context.Context, id string, window, lines int) (string, error) {
	if err := v.check(id); err != nil {
		return "", err
	}
	return v.svc.Scrollback(ctx, id, window, lines)
}

// ReadChanges is Service.ReadChanges on one of the account's sessions.
func (v *AccountSessions) ReadChanges(ctx context.Context, id string, uncommitted bool, bounds domain.ChangesBounds) ([]domain.CheckoutChanges, error) {
	if err := v.check(id); err != nil {
		return nil, err
	}
	return v.svc.ReadChanges(ctx, id, uncommitted, bounds)
}

// Watch is Service.Watch on one of the account's sessions.
func (v *AccountSessions) Watch(sessionID, watchID, pattern string, from int) error {
	if err := v.check(sessionID); err != nil {
		return err
	}
	return v.svc.Watch(sessionID, watchID, pattern, from)
}

// Unwatch is Service.Unwatch on one of the account's sessions.
func (v *AccountSessions) Unwatch(sessionID, watchID string) {
	if v.check(sessionID) == nil {
		v.svc.Unwatch(sessionID, watchID)
	}
}

// EndAll stops the account's live sessions, and only those: an account's
// host removed in its console ends that account's work, not the machine's.
func (v *AccountSessions) EndAll(ctx context.Context) ([]string, error) {
	return v.svc.EndWhere(ctx, v.owns)
}

// WipeAll is EndAll, then a forced Close of each of the account's sessions.
func (v *AccountSessions) WipeAll(ctx context.Context) ([]string, error) {
	return v.svc.WipeWhere(ctx, v.owns)
}

// AccountConversations is one account's conversations: Conversations, each
// read first finding its session in the account's view.
type AccountConversations struct {
	view          *AccountSessions
	conversations *Conversations
}

// Conversations is the account's view of c.
func (v *AccountSessions) Conversations(c *Conversations) AccountConversations {
	return AccountConversations{view: v, conversations: c}
}

// FollowChat is Conversations.FollowChat on one of the account's sessions.
func (a AccountConversations) FollowChat(ctx context.Context, id string, entryMax, batchMax, commandsMax int, older <-chan int64, emit func(ChatBatch) error) error {
	if err := a.view.check(id); err != nil {
		return err
	}
	return a.conversations.FollowChat(ctx, id, entryMax, batchMax, commandsMax, older, emit)
}

// ReadTranscript is Conversations.ReadTranscript on one of the account's
// sessions.
func (a AccountConversations) ReadTranscript(id string, req TranscriptPageRequest) (TranscriptPage, error) {
	if err := a.view.check(id); err != nil {
		return TranscriptPage{}, err
	}
	return a.conversations.ReadTranscript(id, req)
}

// ownerOf is the account of whatever this host holds under id, a create not
// finished included; false when it holds nothing.
func (s *Service) ownerOf(id string) (string, bool) {
	if session, err := s.Get(id); err == nil {
		return session.Owner, true
	}
	left, ok := s.leftUnfinished(id)
	return left.Owner, ok
}

// Claim records an owner on each session an older runner made with none:
// owner answers the account for a session, or "" to leave it unclaimed, and
// therefore in no account's view. It answers the sessions it claimed.
func (s *Service) Claim(owner func(domain.Session) string) []string {
	var claimed []string
	for _, session := range s.List() {
		if session.Owner != "" {
			continue
		}
		account := owner(session)
		if account == "" {
			continue
		}
		s.commit(session.ID, func(cur domain.Session, known bool) (domain.Session, bool) {
			if !known || cur.Owner != "" {
				return cur, false
			}
			cur.Owner = account
			return cur, true
		})
		claimed = append(claimed, session.ID)
	}
	return claimed
}

// UsageLinkUp is Service.UsageLinkUp: a new link, of whichever account.
func (v *AccountSessions) UsageLinkUp() { v.svc.UsageLinkUp() }
