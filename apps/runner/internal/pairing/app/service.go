package app

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
)

// Options configure the pairing service.
type Options struct {
	Store        Store
	ControlPlane ControlPlane
	Signer       TokenSigner
	// Unsealer is optional; without one, Unseal answers PAIR_004.
	Unsealer Unsealer
}

// Service is the pairing use cases.
type Service struct {
	store    Store
	cp       ControlPlane
	signer   TokenSigner
	unsealer Unsealer
}

// New builds the service.
func New(opts Options) *Service {
	return &Service{store: opts.Store, cp: opts.ControlPlane, signer: opts.Signer, unsealer: opts.Unsealer}
}

// RegisterInput is what the `register` subcommand collects.
type RegisterInput struct {
	Token           string
	ControlPlaneURL string
	Name            string
	Facts           json.RawMessage
	// Force re-pairs a host that already has an identity, which is how a
	// machine moves to another workspace.
	Force bool
}

// Register redeems a one-hour, single-use registration token: it generates the
// keypair, sends the public half with the host's facts, and stores what comes
// back. The token is never written to disk — it is spent here and forgotten.
func (s *Service) Register(ctx context.Context, in RegisterInput) (domain.Identity, error) {
	if err := checkRegistration(in); err != nil {
		return domain.Identity{}, err
	}
	// A revoked identity is a machine the user already unpaired; pairing it
	// again is the normal way back, not a move that needs --force.
	existing, _, loadErr := s.store.Load()
	if loadErr == nil && existing.HostID != "" && !existing.Revoked() && !in.Force {
		return domain.Identity{}, domain.ErrAlreadyRegisted.WithDetail(
			"this host is already paired as %s with %s; run `uninstall` first, or `register --force` to replace it",
			existing.HostID, existing.ControlPlaneURL)
	}
	identity, priv, err := redeem(ctx, s.cp, in)
	if err != nil {
		return domain.Identity{}, err
	}
	if loadErr == nil {
		// Where this machine keeps its code is the machine's setting, not the
		// pairing's: moving the host to another account keeps it.
		identity.WorkspacesPath = existing.WorkspacesPath
		// So are the settings chosen for it from the console.
		identity.Preferences = existing.Preferences
	}
	if err := s.store.Save(identity, priv); err != nil {
		return domain.Identity{}, domain.ErrKeyStore.WithDetail("%v", err).WithCause(err)
	}
	return identity, nil
}

// checkRegistration refuses a token or a URL that cannot be right before
// anything is spent.
func checkRegistration(in RegisterInput) error {
	if err := domain.ValidateToken(strings.TrimSpace(in.Token)); err != nil {
		return domain.ErrTokenRejected.WithDetail("%v", err).WithCause(err)
	}
	url := strings.TrimRight(strings.TrimSpace(in.ControlPlaneURL), "/")
	if err := domain.ValidateControlPlaneURL(url); err != nil {
		return domain.ErrControlPlaneURL.WithDetail("%v", err).WithCause(err)
	}
	return nil
}

// redeem spends the token: a fresh keypair, the public half sent with the
// host's facts, and the identity the answer makes, not yet stored.
func redeem(ctx context.Context, cp ControlPlane, in RegisterInput) (domain.Identity, ed25519.PrivateKey, error) {
	url := strings.TrimRight(strings.TrimSpace(in.ControlPlaneURL), "/")
	pub, priv, err := domain.GenerateKey()
	if err != nil {
		return domain.Identity{}, nil, domain.ErrKeyStore.WithDetail("generate a keypair: %v", err).WithCause(err)
	}
	resp, err := cp.Register(ctx, url, RegisterRequest{
		Token:     strings.TrimSpace(in.Token),
		Name:      in.Name,
		PublicKey: domain.EncodePublicKey(pub),
		Facts:     in.Facts,
	})
	if err != nil {
		return domain.Identity{}, nil, err
	}
	if resp.HostID == "" {
		return domain.Identity{}, nil, domain.ErrTokenRejected.WithDetail("the control plane returned no host id")
	}
	channel := domain.Channel(resp.Channel)
	if !channel.Valid() {
		channel = domain.ChannelStable
	}
	return domain.Identity{
		HostID:          resp.HostID,
		AccountID:       resp.AccountID,
		Name:            in.Name,
		ControlPlaneURL: url,
		Fingerprint:     resp.Fingerprint,
		PublicKey:       domain.EncodePublicKey(pub),
		ReleaseBaseURL:  resp.ReleaseBaseURL,
		Channel:         channel,
		RegisteredAt:    time.Now().UTC(),
	}, priv, nil
}

// Identity returns the stored identity, or PAIR_001 when the host has never
// been paired — the error every subcommand that needs a host id reports.
func (s *Service) Identity() (domain.Identity, error) {
	identity, _, err := s.store.Load()
	switch {
	case errors.Is(err, domain.ErrNotPaired):
		return domain.Identity{}, domain.ErrNotRegistered.WithDetail(
			"run the install command from Add host on this machine").WithCause(err)
	case errors.Is(err, domain.ErrKeyPermissions):
		return domain.Identity{}, domain.ErrKeyStore.WithDetail("%v", err).WithCause(err)
	case err != nil:
		return domain.Identity{}, domain.ErrKeyStore.WithDetail("%v", err).WithCause(err)
	}
	if err := identity.Validate(); err != nil {
		return domain.Identity{}, domain.ErrNotRegistered.WithDetail("%v", err).WithCause(err)
	}
	return identity, nil
}

// BootToken mints the short-lived JWT the runner presents on every dial. It is
// signed by the host key, so possession of the file — not a stored bearer
// token — is what authenticates the host.
func (s *Service) BootToken(_ context.Context) (string, error) {
	identity, key, err := s.store.Load()
	if err != nil {
		return "", domain.ErrNotRegistered.WithCause(err)
	}
	jti := make([]byte, 16)
	if _, err := rand.Read(jti); err != nil {
		return "", domain.ErrKeyStore.WithDetail("generate a token id: %v", err).WithCause(err)
	}
	claims := domain.NewBootClaims(identity, hex.EncodeToString(jti), time.Now().UTC())
	token, err := s.signer.Sign(key, claims)
	if err != nil {
		return "", domain.ErrKeyStore.WithDetail("sign the boot token: %v", err).WithCause(err)
	}
	return token, nil
}

// Unseal opens something the control plane sealed to this host's key — an
// installation token on `credentials.grant`. The key never leaves this
// package: the caller gets the plaintext, not the means to make more.
func (s *Service) Unseal(sealed []byte) ([]byte, error) {
	if s.unsealer == nil {
		return nil, domain.ErrKeyStore.WithDetail("this runner cannot open sealed credentials")
	}
	_, key, err := s.store.Load()
	if err != nil {
		return nil, domain.ErrNotRegistered.WithCause(err)
	}
	plain, err := s.unsealer.Unseal(key, sealed)
	if err != nil {
		return nil, domain.ErrKeyStore.WithDetail("the sealed credential could not be opened").WithCause(err)
	}
	return plain, nil
}

// directProofContext is the prefix every transcript ProveDirect signs must
// begin with (internal/direct's ProofContext). The host key also signs boot
// tokens; refusing anything else keeps this from being a signing oracle for
// them.
const directProofContext = "oppenheimer/direct/v1/"

// ProveDirect signs a direct path's host proof with the host key, and returns
// the public half beside the signature. Like
// Unseal, the key never leaves this package.
func (s *Service) ProveDirect(transcript []byte) (ed25519.PublicKey, []byte, error) {
	if !bytes.HasPrefix(transcript, []byte(directProofContext)) {
		return nil, nil, domain.ErrKeyStore.WithDetail("refusing to sign something that is not a direct path's host proof")
	}
	_, key, err := s.store.Load()
	if err != nil {
		return nil, nil, domain.ErrNotRegistered.WithCause(err)
	}
	pub, ok := key.Public().(ed25519.PublicKey)
	if !ok {
		return nil, nil, domain.ErrKeyStore.WithDetail("the host key is not Ed25519")
	}
	return pub, ed25519.Sign(key, transcript), nil
}

// SetChannel switches the release channel this host follows.
func (s *Service) SetChannel(channel domain.Channel) (domain.Identity, error) {
	if !channel.Valid() {
		return domain.Identity{}, domain.ErrControlPlaneURL.WithDetail("unknown channel %q", channel)
	}
	return s.mutate(func(i *domain.Identity) { i.Channel = channel })
}

// SetPin freezes or unfreezes automatic updates on this host.
func (s *Service) SetPin(version string) (domain.Identity, error) {
	return s.mutate(func(i *domain.Identity) { i.PinnedVersion = version })
}

// SetWorkspaces records where sessions' checkouts live. The caller has
// already checked the directory (`layout.ChooseWorkspaces`) and that no session
// still has a checkout under the old one.
func (s *Service) SetWorkspaces(path string) (domain.Identity, error) {
	return s.mutate(func(i *domain.Identity) { i.WorkspacesPath = path })
}

// SetPreferences records the host's settings chosen from the console: each
// name to its value, and an empty value clears that one. The caller has
// already checked every value against the form its variable takes.
func (s *Service) SetPreferences(changes map[string]string) (domain.Identity, error) {
	return s.mutate(func(i *domain.Identity) {
		for name, value := range changes {
			if value == "" {
				delete(i.Preferences, name)
				continue
			}
			if i.Preferences == nil {
				i.Preferences = map[string]string{}
			}
			i.Preferences[name] = value
		}
	})
}

// MarkRevoked records that the control plane unpaired this host. The first
// time is the one that stands.
func (s *Service) MarkRevoked() (domain.Identity, error) {
	now := time.Now().UTC()
	return s.mutate(func(i *domain.Identity) {
		if i.RevokedAt == nil {
			i.RevokedAt = &now
		}
	})
}

// Unregistration is what Unregister did: the identity it erased here, and
// why the control plane was not told, if it was not.
type Unregistration struct {
	Identity domain.Identity
	// RevokeErr is why the host is still paired at the control plane: it could
	// not be reached, it refused the key, or no assertion could be signed. Nil
	// when the control plane unpaired the host (or no longer knew it).
	RevokeErr error
}

// Revoked reports whether the control plane let go of the host.
func (u Unregistration) Revoked() bool { return u.RevokeErr == nil }

// Unregister revokes the host at the control plane and erases the local
// identity. A control plane that cannot be reached does not stop the local
// half: the user asked for this machine to stop being a host. What it does do
// is change the answer — RevokeErr says why the control plane still lists the
// host and still trusts its key, and the caller must not report success.
func (s *Service) Unregister(ctx context.Context) (Unregistration, error) {
	identity, err := s.Identity()
	if err != nil {
		return Unregistration{}, err
	}
	result := Unregistration{Identity: identity}
	assertion, err := s.BootToken(ctx)
	if err == nil {
		err = s.cp.Revoke(ctx, identity.ControlPlaneURL, assertion)
	}
	result.RevokeErr = err
	if err := s.store.Clear(); err != nil {
		return result, domain.ErrKeyStore.WithDetail("%v", err).WithCause(err)
	}
	return result, nil
}

func (s *Service) mutate(apply func(*domain.Identity)) (domain.Identity, error) {
	identity, err := s.Identity()
	if err != nil {
		return domain.Identity{}, err
	}
	apply(&identity)
	if err := s.store.SaveIdentity(identity); err != nil {
		return domain.Identity{}, domain.ErrKeyStore.WithDetail("%v", err).WithCause(err)
	}
	return identity, nil
}
