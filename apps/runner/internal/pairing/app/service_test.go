package app_test

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/golang-jwt/jwt/v5"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/file"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/memory"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/token"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

const validToken = "opr_reg_0123456789abcdef0123"

func newService(t *testing.T) (*app.Service, *file.Store, *memory.ControlPlane) {
	t.Helper()
	store := file.New(t.TempDir())
	cp := memory.New()
	return app.New(app.Options{Store: store, ControlPlane: cp, Signer: token.New()}), store, cp
}

func register(t *testing.T, svc *app.Service) domain.Identity {
	t.Helper()
	identity, err := svc.Register(context.Background(), app.RegisterInput{
		Token:           validToken,
		ControlPlaneURL: "https://app.oppenheimer.dev",
		Name:            "mac-studio",
		Facts:           json.RawMessage(`{"platform":"macos"}`),
	})
	if err != nil {
		t.Fatalf("register: %v", err)
	}
	return identity
}

func TestRegisterStoresTheIdentityAndPinsTheFingerprint(t *testing.T) {
	svc, store, cp := newService(t)

	identity := register(t, svc)

	if identity.HostID != "host_01HZ" || identity.Fingerprint == "" {
		t.Fatalf("identity = %+v", identity)
	}
	// The account the pairing answered is kept: the work folder's top level
	// is named by it, and no later command repeats it.
	if identity.AccountID != "acct_01HZ" {
		t.Fatalf("account = %q, want the one registration answered", identity.AccountID)
	}
	if identity.Channel != domain.ChannelStable {
		t.Fatalf("channel = %q, want the default stable", identity.Channel)
	}
	if len(cp.Requests) != 1 || cp.Requests[0].Token != validToken {
		t.Fatalf("requests = %+v", cp.Requests)
	}
	// The key the control plane is sent is the public half of the one kept
	// on disk: the host proves itself with a key it generated and kept.
	_, key, err := store.Load()
	if err != nil {
		t.Fatalf("load after register: %v", err)
	}
	stored := domain.EncodePublicKey(key.Public().(ed25519.PublicKey))
	if cp.Requests[0].PublicKey != stored || identity.PublicKey != stored {
		t.Fatalf("sent %q, identity %q, want the stored key's public half %q",
			cp.Requests[0].PublicKey, identity.PublicKey, stored)
	}
	// Nor is the private half sent under any other field. The seed's leading
	// bytes open every encoding of the private key, the seed alone or whole.
	body, err := json.Marshal(cp.Requests[0])
	if err != nil {
		t.Fatal(err)
	}
	seed := key.Seed()
	for _, encoded := range []string{
		base64.StdEncoding.EncodeToString(seed),
		base64.URLEncoding.EncodeToString(seed),
		hex.EncodeToString(seed),
	} {
		if strings.Contains(string(body), encoded[:40]) {
			t.Fatalf("the register request carries the private key: %s", body)
		}
	}
	if strings.Contains(string(body), "PRIVATE") {
		t.Fatalf("the register request carries a private key block: %s", body)
	}
}

func TestRegisterWritesTheKey0600AndNeverStoresTheToken(t *testing.T) {
	svc, store, _ := newService(t)

	register(t, svc)

	info, err := os.Stat(store.KeyPath())
	if err != nil {
		t.Fatal(err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Fatalf("host.key is %#o, want 0600", perm)
	}
	config, err := os.ReadFile(store.ConfigPath())
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(config), validToken) {
		t.Fatal("the registration token must never be written to disk")
	}
	info, err = os.Stat(store.ConfigPath())
	if err != nil {
		t.Fatal(err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Fatalf("config.json is %#o, want 0600", perm)
	}
}

func TestRegisterRefusesASecondPairingWithoutForce(t *testing.T) {
	svc, _, _ := newService(t)
	register(t, svc)

	_, err := svc.Register(context.Background(), app.RegisterInput{
		Token: validToken, ControlPlaneURL: "https://app.oppenheimer.dev",
	})

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "PAIR_002" {
		t.Fatalf("err = %v, want PAIR_002", err)
	}
}

func TestRegisterMovesAHostWithForce(t *testing.T) {
	svc, _, cp := newService(t)
	register(t, svc)
	cp.Response.HostID = "host_02AB"

	identity, err := svc.Register(context.Background(), app.RegisterInput{
		Token: validToken, ControlPlaneURL: "https://app.oppenheimer.dev", Force: true,
	})
	if err != nil {
		t.Fatalf("force register: %v", err)
	}
	if identity.HostID != "host_02AB" {
		t.Fatalf("host id = %q", identity.HostID)
	}
}

func TestMarkRevokedKeepsTheFirstTimeAndLetsTheHostPairAgainWithoutForce(t *testing.T) {
	svc, _, cp := newService(t)
	register(t, svc)

	first, err := svc.MarkRevoked()
	if err != nil {
		t.Fatalf("mark revoked: %v", err)
	}
	if !first.Revoked() {
		t.Fatal("identity is not revoked")
	}
	again, err := svc.MarkRevoked()
	if err != nil {
		t.Fatalf("mark revoked again: %v", err)
	}
	if !again.RevokedAt.Equal(*first.RevokedAt) {
		t.Fatalf("revokedAt moved from %v to %v", first.RevokedAt, again.RevokedAt)
	}

	// An unpaired machine is paired again the ordinary way: no --force, and
	// the fresh identity is not revoked.
	cp.Response.HostID = "host_02AB"
	identity, err := svc.Register(context.Background(), app.RegisterInput{
		Token: validToken, ControlPlaneURL: "https://app.oppenheimer.dev",
	})
	if err != nil {
		t.Fatalf("register after revocation: %v", err)
	}
	if identity.HostID != "host_02AB" || identity.Revoked() {
		t.Fatalf("identity = %+v", identity)
	}
}

func TestRegisterRejectsSomethingThatIsNotARegistrationToken(t *testing.T) {
	svc, _, _ := newService(t)

	_, err := svc.Register(context.Background(), app.RegisterInput{
		Token: "sk-live-not-a-registration-token", ControlPlaneURL: "https://app.oppenheimer.dev",
	})

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "PAIR_003" {
		t.Fatalf("err = %v, want PAIR_003", err)
	}
}

func TestRegisterRefusesAPlaintextControlPlane(t *testing.T) {
	svc, _, _ := newService(t)

	_, err := svc.Register(context.Background(), app.RegisterInput{
		Token: validToken, ControlPlaneURL: "http://app.oppenheimer.dev",
	})

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "PAIR_005" {
		t.Fatalf("err = %v, want PAIR_005 for a plaintext control plane", err)
	}
}

func TestRegisterAllowsLoopbackOverPlainHTTPForDevelopment(t *testing.T) {
	svc, _, _ := newService(t)

	if _, err := svc.Register(context.Background(), app.RegisterInput{
		Token: validToken, ControlPlaneURL: "http://localhost:3005",
	}); err != nil {
		t.Fatalf("register against a local control plane: %v", err)
	}
}

func TestIdentityOnAnUnpairedHostSaysHowToPairIt(t *testing.T) {
	svc, _, _ := newService(t)

	_, err := svc.Identity()

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "PAIR_001" {
		t.Fatalf("err = %v, want PAIR_001", err)
	}
	if !strings.Contains(prob.Detail, "Add host") {
		t.Fatalf("detail = %q, want it to say where to get a token", prob.Detail)
	}
}

func TestBootTokenIsSignedByTheHostKeyAndExpires(t *testing.T) {
	svc, store, _ := newService(t)
	identity := register(t, svc)

	raw, err := svc.BootToken(context.Background())
	if err != nil {
		t.Fatalf("boot token: %v", err)
	}

	_, key, err := store.Load()
	if err != nil {
		t.Fatal(err)
	}
	parsed, err := jwt.Parse(raw, func(*jwt.Token) (any, error) { return key.Public(), nil },
		jwt.WithValidMethods([]string{"EdDSA"}), jwt.WithAudience(identity.ControlPlaneURL))
	if err != nil {
		t.Fatalf("verify with the host public key: %v", err)
	}
	subject, err := parsed.Claims.GetSubject()
	if err != nil || subject != identity.HostID {
		t.Fatalf("subject = %q, want %q", subject, identity.HostID)
	}
	exp, err := parsed.Claims.GetExpirationTime()
	if err != nil || exp == nil {
		t.Fatalf("a boot token must expire: %v", err)
	}
	if id, _ := parsed.Claims.(jwt.MapClaims)["jti"].(string); id == "" {
		t.Fatal("a boot token must carry a jti the control plane can replay-check")
	}
}

func TestLoadRefusesAKeyOtherAccountsCanRead(t *testing.T) {
	svc, store, _ := newService(t)
	register(t, svc)
	if err := os.Chmod(store.KeyPath(), 0o644); err != nil {
		t.Fatal(err)
	}

	_, err := svc.Identity()

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "PAIR_004" {
		t.Fatalf("err = %v, want PAIR_004 for a world-readable key", err)
	}
}

func TestSetChannelAndPinPersist(t *testing.T) {
	svc, store, _ := newService(t)
	register(t, svc)

	if _, err := svc.SetChannel(domain.ChannelBeta); err != nil {
		t.Fatal(err)
	}
	identity, err := svc.SetPin("1.4.0")
	if err != nil {
		t.Fatal(err)
	}
	if !identity.Pinned() {
		t.Fatal("a pinned host reports itself pinned")
	}

	reloaded, _, err := store.Load()
	if err != nil {
		t.Fatal(err)
	}
	if reloaded.Channel != domain.ChannelBeta || reloaded.PinnedVersion != "1.4.0" {
		t.Fatalf("reloaded = %+v", reloaded)
	}
}

func TestUnregisterRevokesWithTheHostAssertionAndErasesTheIdentity(t *testing.T) {
	svc, store, cp := newService(t)
	identity := register(t, svc)
	_, key, err := store.Load()
	if err != nil {
		t.Fatal(err)
	}

	if result, err := svc.Unregister(context.Background()); err != nil || !result.Revoked() {
		t.Fatalf("unregister: revokeErr=%v err=%v", result.RevokeErr, err)
	}
	if len(cp.Revoked) != 1 {
		t.Fatalf("revoked = %v, want exactly one call", cp.Revoked)
	}
	// Uninstall authenticates with the boot assertion, and the host names
	// itself by that token's subject rather than by an id in the path.
	parsed, err := jwt.Parse(cp.Revoked[0], func(*jwt.Token) (any, error) { return key.Public(), nil },
		jwt.WithValidMethods([]string{"EdDSA"}), jwt.WithAudience(identity.ControlPlaneURL))
	if err != nil {
		t.Fatalf("the revoke call must carry the host assertion: %v", err)
	}
	if subject, err := parsed.Claims.GetSubject(); err != nil || subject != identity.HostID {
		t.Fatalf("assertion subject = %q, want %q", subject, identity.HostID)
	}
	if _, err := os.Stat(store.KeyPath()); !os.IsNotExist(err) {
		t.Fatal("the host key must be gone after unregister")
	}
	if _, err := svc.Identity(); err == nil {
		t.Fatal("the host must read as unpaired after unregister")
	}
}

func TestUnregisterKeepsWhyTheControlPlaneDidNotHear(t *testing.T) {
	svc, store, cp := newService(t)
	identity := register(t, svc)
	refused := domain.ErrRevokeRefused.WithDetail("DELETE https://cp.example.test/api/v1/hosts/self answered 401")
	cp.RevokeErr = refused

	result, err := svc.Unregister(context.Background())
	if err != nil {
		t.Fatalf("unregister: %v", err)
	}
	// The local half still happens — the user asked for it — but the caller
	// gets the reason, not a bare "no", so it can tell a refused key from a
	// network that is down, and the identity it erased, to say what to remove.
	if result.Revoked() || !errors.Is(result.RevokeErr, refused) {
		t.Fatalf("revokeErr = %v, want the control plane's refusal", result.RevokeErr)
	}
	if result.Identity.HostID != identity.HostID || result.Identity.ControlPlaneURL != identity.ControlPlaneURL {
		t.Fatalf("identity = %+v, want the one that was erased", result.Identity)
	}
	if _, err := os.Stat(store.KeyPath()); !os.IsNotExist(err) {
		t.Fatal("the host key must be gone after unregister")
	}
}

func TestAHostErasedWhileStillPairedCanPairAgainWithoutForce(t *testing.T) {
	svc, _, cp := newService(t)
	register(t, svc)
	cp.RevokeErr = domain.ErrUnreachable.WithDetail("connection refused")
	if _, err := svc.Unregister(context.Background()); err != nil {
		t.Fatalf("unregister: %v", err)
	}

	// Once the person removed the old host in the console, the install command
	// from Add host must work as on a fresh machine.
	cp.Response.HostID = "host_02"
	identity := register(t, svc)
	if identity.HostID != "host_02" {
		t.Fatalf("host id = %q, want the new pairing", identity.HostID)
	}
}

func TestSaveIsAtomicEnoughToLeaveNoStrayFiles(t *testing.T) {
	svc, store, _ := newService(t)
	register(t, svc)

	entries, err := os.ReadDir(filepath.Dir(store.ConfigPath()))
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".") {
			t.Fatalf("temp file %q survived the write", e.Name())
		}
	}
}

func TestAChosenWorkspacesDirectorySurvivesARepair(t *testing.T) {
	svc, _, _ := newService(t)
	register(t, svc)
	if _, err := svc.SetWorkspaces("/srv/code"); err != nil {
		t.Fatal(err)
	}

	identity, err := svc.Register(context.Background(), app.RegisterInput{
		Token: validToken, ControlPlaneURL: "https://app.oppenheimer.dev", Force: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if identity.WorkspacesPath != "/srv/code" {
		t.Fatalf("workspacesPath = %q after re-pairing", identity.WorkspacesPath)
	}
}

// The settings chosen for the host from the console are the machine's too:
// pairing it again keeps them. Breaks if `register --force` quietly puts
// every one back to its default.
func TestTheHostsPreferencesSurviveARepair(t *testing.T) {
	svc, _, _ := newService(t)
	register(t, svc)
	if _, err := svc.SetPreferences(map[string]string{"RUNNER_IDLE_STOP": "4h"}); err != nil {
		t.Fatal(err)
	}

	identity, err := svc.Register(context.Background(), app.RegisterInput{
		Token: validToken, ControlPlaneURL: "https://app.oppenheimer.dev", Force: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if identity.Preferences["RUNNER_IDLE_STOP"] != "4h" {
		t.Fatalf("preferences = %v after re-pairing", identity.Preferences)
	}
}

// The direct path's host proof is signed with the key registration sent the
// public half of, so a browser can check it against the fingerprint the
// console and `runner status` show. Anything that is not a proof transcript
// is refused: the same key signs boot tokens, and this must not be a way to
// sign one.
func TestProveDirectSignsOnlyAProofTranscriptWithTheHostKey(t *testing.T) {
	svc, _, _ := newService(t)
	identity := register(t, svc)

	transcript := []byte("oppenheimer/direct/v1/host-proof\nnonce:x\n")
	pub, sig, err := svc.ProveDirect(transcript)
	if err != nil {
		t.Fatalf("prove: %v", err)
	}
	if domain.EncodePublicKey(pub) != identity.PublicKey {
		t.Fatal("the proof carries a key that is not the one registration sent")
	}
	if !ed25519.Verify(pub, transcript, sig) {
		t.Fatal("the proof does not verify")
	}

	if _, _, err := svc.ProveDirect([]byte("eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJob3N0In0")); err == nil {
		t.Fatal("ProveDirect signed something that is not a proof transcript")
	}
}
