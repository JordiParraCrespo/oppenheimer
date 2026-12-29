package daemon

import (
	"context"
	"log/slog"
	"slices"
	"sync"
	"time"

	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// identityRecheck is how often the daemon reads the registry again: an
// account paired or unpaired from the host's CLI while it runs gets, or
// loses, its link within this.
const identityRecheck = 5 * time.Second

// runningLink is one account's link the daemon runs, and the identity it
// was started with.
type runningLink struct {
	cancel   context.CancelFunc
	hostID   string
	key      string
	primary  bool
	finished chan struct{}
}

// identityLoop runs one link per paired account for as long as ctx lives.
// An account paired while it runs gets its link; one unpaired from this
// machine loses it, and its sessions stop (their checkouts stay); one paired
// again under a new host restarts its link with the new key.
func (d *Daemon) identityLoop(ctx context.Context, logger *slog.Logger) {
	running := map[string]*runningLink{}
	var wg sync.WaitGroup
	defer func() {
		for _, r := range running {
			r.cancel()
		}
		wg.Wait()
	}()
	for {
		d.syncLinks(ctx, logger, running, &wg)
		select {
		case <-ctx.Done():
			return
		case <-time.After(identityRecheck):
		}
	}
}

func (d *Daemon) syncLinks(ctx context.Context, logger *slog.Logger, running map[string]*runningLink, wg *sync.WaitGroup) {
	accounts, err := d.Identities.Accounts()
	if err != nil {
		logger.Error("could not read this host's identities", slog.Any("error", err))
		return
	}
	identities, err := d.Identities.All()
	if err != nil {
		logger.Warn("an identity on this host could not be read; its link stays down", slog.Any("error", err))
	}
	want := map[string]pairdomain.Identity{}
	for _, identity := range identities {
		if identity.Revoked() {
			continue
		}
		want[identity.Account()] = identity
	}
	d.linksWanted.set(len(want))
	primary := ""
	if len(accounts) > 0 {
		primary = accounts[0]
	}
	revoked := map[string]bool{}
	for _, identity := range identities {
		if identity.Revoked() {
			revoked[identity.Account()] = true
		}
	}
	for account, r := range running {
		identity, ok := want[account]
		if ok && identity.HostID == r.hostID && identity.PublicKey == r.key && (account == primary) == r.primary {
			continue
		}
		// Revoked by the control plane: its link is still stopping or wiping
		// the account's sessions, and retries until that succeeds. It is let
		// finish on its own, never cancelled halfway.
		if revoked[account] {
			select {
			case <-r.finished:
				delete(running, account)
			default:
			}
			continue
		}
		r.cancel()
		<-r.finished
		delete(running, account)
		if slices.Contains(accounts, account) {
			continue
		}
		// Unpaired from this machine: nothing can drive its sessions now.
		ended, err := d.Sessions.ForAccount(account, nil).EndAll(context.WithoutCancel(ctx))
		logger.Info("an account was unpaired from this host; its sessions are stopped",
			slog.String("account", account), slog.Any("sessions", ended), slog.Any("error", err))
	}
	for account, identity := range want {
		if _, ok := running[account]; ok {
			continue
		}
		pairing, err := d.Identities.For(account)
		if err != nil {
			logger.Error("could not open an identity", slog.String("account", account), slog.Any("error", err))
			continue
		}
		linkCtx, cancel := context.WithCancel(ctx)
		r := &runningLink{cancel: cancel, hostID: identity.HostID, key: identity.PublicKey, primary: account == primary, finished: make(chan struct{})}
		running[account] = r
		wg.Add(1)
		crash.Go("keeping an account's link", func() {
			defer wg.Done()
			defer close(r.finished)
			crash.Keep(linkCtx, "keeping an account's link", func(ctx context.Context) {
				d.linkLoop(ctx, logger, identity, pairing, r.primary)
			})
		})
	}
	for _, identity := range identities {
		if identity.Revoked() {
			logger.Debug("this account unpaired this host; its link stays down until it is paired again",
				slog.String("account", identity.Account()), slog.Time("revokedAt", *identity.RevokedAt))
		}
	}
}

// claimUnowned gives each session an older runner made, which records no
// account, the account it belongs to: the one its work folder is under, or,
// for a session whose folder names no paired account (a folder session, one
// the host's CLI made) on a machine with one identity, that one, since an
// older runner held only one. A session whose folder is another account's (a
// host that account removed, then paired again by this one) stays in no
// account's view rather than in a guessed one, and is logged.
//
// The cloud ledger records nothing to tell its starts apart by, so its
// unowned starts are claimed by the account whose identity was moved from an
// older runner's layout, as the registry recorded it, whose starts they all
// are; on a machine never on that layout there are none.
func (d *Daemon) claimUnowned(logger *slog.Logger) {
	accounts, err := d.Identities.Accounts()
	if err != nil || len(accounts) == 0 {
		return
	}
	// A session whose folder names no account (a folder session, one the
	// CLI made) was the older runner's one identity's: the account the
	// registry recorded as migrated while it is still paired, or, on a
	// machine that never migrated, its one account.
	migrated, err := d.Identities.Migrated()
	if err != nil {
		migrated = ""
	}
	legacy := ""
	switch {
	case migrated != "":
		if slices.Contains(accounts, migrated) {
			legacy = migrated
		}
	case len(accounts) == 1:
		legacy = accounts[0]
	}
	claimed := d.Sessions.Claim(func(session sessionsdomain.Session) string {
		if slices.Contains(accounts, session.AccountID) {
			return session.AccountID
		}
		if session.AccountID == "" || session.AccountID == sessionsdomain.LocalID {
			return legacy
		}
		return ""
	})
	if len(claimed) > 0 {
		logger.Info("sessions an older runner made are now their account's", slog.Any("sessions", claimed))
	}
	if migrated != "" && slices.Contains(accounts, migrated) {
		if err := sessions.NewCloudLedger(d.Paths.State()).Claim(migrated); err != nil {
			logger.Warn("could not claim the cloud starts an older runner recorded", slog.Any("error", err))
		}
	}
	for _, session := range d.Sessions.List() {
		if session.Owner == "" && session.State.Live() {
			logger.Warn("a session no paired account owns; no link reports it", slog.String("session", session.ID))
		}
	}
}

// linkServed runs each time a link comes up: the first time, the older
// runner's identity files go, since the new layout has now served a link
// and a rollback no longer needs them.
func (d *Daemon) linkServed() {
	d.legacyDropped.Do(func() {
		if d.Identities != nil {
			_ = d.Identities.DropLegacy()
		}
	})
}
