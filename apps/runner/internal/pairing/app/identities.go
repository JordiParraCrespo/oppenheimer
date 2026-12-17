package app

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"slices"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// IdentitiesOptions configure the machine's identities.
type IdentitiesOptions struct {
	Registry     Registry
	ControlPlane ControlPlane
	Signer       TokenSigner
	// Unsealer is optional, as Options.Unsealer.
	Unsealer Unsealer
}

// Identities is every account this machine is paired with, each a host of
// its own in that account: one identity, one key, one link each. The first
// paired also keeps the machine's settings (domain.MachineSettings), which
// are the machine's whatever account changes them.
type Identities struct {
	registry Registry
	cp       ControlPlane
	signer   TokenSigner
	unsealer Unsealer
}

// NewIdentities builds the machine's identities.
func NewIdentities(opts IdentitiesOptions) *Identities {
	return &Identities{registry: opts.Registry, cp: opts.ControlPlane, signer: opts.Signer, unsealer: opts.Unsealer}
}

// Migrate moves an older runner's single identity into the registry.
func (s *Identities) Migrate() (bool, error) {
	migrated, err := s.registry.Migrate()
	return migrated, s.problem(err)
}

// Migrated is the account of the identity an older runner kept, once it is
// moved into the registry; "" on a machine paired on this layout.
func (s *Identities) Migrated() (string, error) {
	account, err := s.registry.Migrated()
	return account, s.problem(err)
}

// Version is the identity layout the machine is on.
func (s *Identities) Version() (int, error) {
	version, err := s.registry.Version()
	return version, s.problem(err)
}

// DropLegacy removes an older runner's files once they are no longer its
// way back.
func (s *Identities) DropLegacy() error { return s.problem(s.registry.DropLegacy()) }

// Accounts lists the accounts paired here, the first paired first.
func (s *Identities) Accounts() ([]string, error) {
	accounts, err := s.registry.Accounts()
	return accounts, s.problem(err)
}

// For is the pairing of one account, PAIR_011 when it is not paired here.
func (s *Identities) For(account string) (*Service, error) {
	accounts, err := s.Accounts()
	if err != nil {
		return nil, err
	}
	if !slices.Contains(accounts, account) {
		return nil, domain.ErrNoIdentity.WithDetail("no identity for account %q on this host", account)
	}
	return s.service(account)
}

func (s *Identities) service(account string) (*Service, error) {
	store, err := s.registry.Store(account)
	if err != nil {
		return nil, s.problem(err)
	}
	return New(Options{Store: store, ControlPlane: s.cp, Signer: s.signer, Unsealer: s.unsealer}), nil
}

// Primary is the first account's pairing, which holds the machine's
// settings. It follows the registry: once the first account is unpaired,
// the same Service is the next one's, so a daemon that holds it never
// writes to an identity that is gone. A machine paired with none answers
// PAIR_001 from every method.
func (s *Identities) Primary() *Service {
	return New(Options{Store: primaryStore{s.registry}, ControlPlane: s.cp, Signer: s.signer, Unsealer: s.unsealer})
}

// All is each paired account's identity, the first paired first. One that
// cannot be read is left out and its error joined, so a broken identity
// does not take the others' links down with it.
func (s *Identities) All() ([]domain.Identity, error) {
	accounts, err := s.Accounts()
	if err != nil {
		return nil, err
	}
	var out []domain.Identity
	var errs []error
	for _, account := range accounts {
		svc, err := s.service(account)
		if err == nil {
			var identity domain.Identity
			if identity, err = svc.Identity(); err == nil {
				out = append(out, identity)
				continue
			}
		}
		errs = append(errs, err)
	}
	return out, errors.Join(errs...)
}

// IdentitiesRegisterInput is RegisterInput for a machine of several
// accounts.
type IdentitiesRegisterInput struct {
	RegisterInput
	// Account, when the install command names it, is the account the token
	// belongs to: a machine already paired with it refuses before the token
	// is spent. Empty is an install command that names none.
	Account string
	// Duplicate, when set, hears that the token made a second host for an
	// account already paired here, and whether revoking it failed (nil when it
	// was revoked).
	Duplicate func(revokeErr error)
}

// Register adds the identity a registration token pairs: a machine paired
// with other accounts keeps them, each its own host. It replaces an identity
// only for the same account, with Force (a host removed in the console and
// paired again), or when that identity was revoked.
//
// Which account a token belongs to is known before it is spent only when
// the caller names it; otherwise it is the control plane's answer, and a
// token for an account already paired here has by then made a second host
// for it, which is revoked again at once with its own new key. Refused as
// already paired (PAIR_002), it answers the identity that stays, which an
// installer run again keeps.
func (s *Identities) Register(ctx context.Context, in IdentitiesRegisterInput) (domain.Identity, error) {
	if err := checkRegistration(in.RegisterInput); err != nil {
		return domain.Identity{}, err
	}
	if _, err := s.Migrate(); err != nil {
		return domain.Identity{}, err
	}
	if in.Account != "" && !in.Force {
		if existing, ok := s.live(in.Account); ok {
			return existing, alreadyPaired(existing)
		}
	}
	identity, priv, err := redeem(ctx, s.cp, in.RegisterInput)
	if err != nil {
		return domain.Identity{}, err
	}
	account := identity.Account()
	if err := domain.ValidateAccount(account); err != nil {
		return domain.Identity{}, domain.ErrTokenRejected.WithDetail("the control plane answered an account this host cannot name: %v", err)
	}
	existing, held := s.live(account)
	if held && !in.Force {
		revokeErr := s.revokeNew(ctx, identity, priv)
		if in.Duplicate != nil {
			in.Duplicate(revokeErr)
		}
		return existing, alreadyPaired(existing)
	}
	accounts, err := s.Accounts()
	if err != nil {
		return domain.Identity{}, err
	}
	// The first identity keeps the machine's settings; replacing it keeps
	// them too.
	if (len(accounts) == 0 || accounts[0] == account) && s.has(account) {
		if previous, err := s.load(account); err == nil {
			identity = identity.WithMachineSettings(previous.MachineSettings())
		}
	}
	store, err := s.registry.Store(account)
	if err != nil {
		return domain.Identity{}, s.problem(err)
	}
	if err := store.Save(identity, priv); err != nil {
		return domain.Identity{}, domain.ErrKeyStore.WithDetail("%v", err).WithCause(err)
	}
	if err := s.registry.Add(account); err != nil {
		return domain.Identity{}, s.problem(err)
	}
	return identity, nil
}

// Unpair revokes one account's host at the control plane and forgets its
// identity here; the machine's other accounts keep theirs. When it was the
// first, the next takes the machine's settings over. As Unregister, a
// control plane that cannot be reached does not stop the local half, and
// RevokeErr says so.
func (s *Identities) Unpair(ctx context.Context, account string) (Unregistration, error) {
	svc, err := s.For(account)
	if err != nil {
		return Unregistration{}, err
	}
	accounts, err := s.Accounts()
	if err != nil {
		return Unregistration{}, err
	}
	leaving, _ := svc.Identity()
	if len(accounts) > 1 && accounts[0] == account {
		if next, err := s.service(accounts[1]); err == nil {
			settings := leaving.MachineSettings()
			if _, err := next.mutate(func(i *domain.Identity) { *i = i.WithMachineSettings(settings) }); err != nil {
				return Unregistration{}, err
			}
		}
	}
	result, err := svc.Unregister(ctx)
	if err != nil {
		return result, err
	}
	if err := s.registry.Remove(account); err != nil {
		return result, s.problem(err)
	}
	return result, nil
}

func (s *Identities) has(account string) bool {
	accounts, err := s.Accounts()
	return err == nil && slices.Contains(accounts, account)
}

func (s *Identities) load(account string) (domain.Identity, error) {
	svc, err := s.service(account)
	if err != nil {
		return domain.Identity{}, err
	}
	return svc.Identity()
}

// live is account's identity when it is paired here and not revoked.
func (s *Identities) live(account string) (domain.Identity, bool) {
	if !s.has(account) {
		return domain.Identity{}, false
	}
	identity, err := s.load(account)
	if err != nil || identity.Revoked() {
		return domain.Identity{}, false
	}
	return identity, true
}

// revokeNew unpairs at the control plane a host just registered and not
// kept, and says why when it could not: one that stays is listed in the
// console, where its owner can remove it.
func (s *Identities) revokeNew(ctx context.Context, identity domain.Identity, key ed25519.PrivateKey) error {
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return err
	}
	jti := hex.EncodeToString(raw)
	claims := domain.NewBootClaims(identity, jti, identity.RegisteredAt)
	assertion, err := s.signer.Sign(key, claims)
	if err != nil {
		return err
	}
	return s.cp.Revoke(ctx, identity.ControlPlaneURL, assertion)
}

func alreadyPaired(existing domain.Identity) error {
	return domain.ErrAlreadyRegisted.WithDetail(
		"this host is already paired with account %s as %s (%s); run `unpair %s` first, or `register --force` to replace that pairing",
		existing.Account(), existing.Name, existing.HostID, existing.Account())
}

// problem maps the registry's errors onto the catalog; nil and problems
// pass through.
func (s *Identities) problem(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, domain.ErrLayoutNewer):
		return domain.ErrLayout.WithDetail("%v; update this runner", err).WithCause(err)
	case errors.Is(err, domain.ErrAccount):
		return domain.ErrNoIdentity.WithDetail("%v", err).WithCause(err)
	}
	var known *problem.Error
	if errors.As(err, &known) {
		return err
	}
	return domain.ErrKeyStore.WithDetail("%v", err).WithCause(err)
}

// primaryStore is the first account's store, looked up on every call.
type primaryStore struct{ registry Registry }

func (p primaryStore) store() (Store, error) {
	accounts, err := p.registry.Accounts()
	if err != nil {
		return nil, err
	}
	if len(accounts) == 0 {
		return unpaired{}, nil
	}
	return p.registry.Store(accounts[0])
}

func (p primaryStore) Load() (domain.Identity, ed25519.PrivateKey, error) {
	store, err := p.store()
	if err != nil {
		return domain.Identity{}, nil, err
	}
	return store.Load()
}

func (p primaryStore) Save(identity domain.Identity, key ed25519.PrivateKey) error {
	store, err := p.store()
	if err != nil {
		return err
	}
	return store.Save(identity, key)
}

func (p primaryStore) SaveIdentity(identity domain.Identity) error {
	store, err := p.store()
	if err != nil {
		return err
	}
	return store.SaveIdentity(identity)
}

func (p primaryStore) Clear() error {
	store, err := p.store()
	if err != nil {
		return err
	}
	return store.Clear()
}

// unpaired is the store of a machine paired with no account.
type unpaired struct{}

func (unpaired) Load() (domain.Identity, ed25519.PrivateKey, error) {
	return domain.Identity{}, nil, domain.ErrNotPaired
}
func (unpaired) Save(domain.Identity, ed25519.PrivateKey) error { return domain.ErrNotPaired }
func (unpaired) SaveIdentity(domain.Identity) error             { return domain.ErrNotPaired }
func (unpaired) Clear() error                                   { return nil }
