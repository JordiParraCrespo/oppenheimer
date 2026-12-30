package app_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/file"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/memory"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/token"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

func newIdentities(t *testing.T) (*app.Identities, string, *memory.ControlPlane) {
	t.Helper()
	home := t.TempDir()
	cp := memory.New()
	return app.NewIdentities(app.IdentitiesOptions{
		Registry: file.NewRegistry(home), ControlPlane: cp, Signer: token.New(),
	}), home, cp
}

func pairAs(t *testing.T, ids *app.Identities, cp *memory.ControlPlane, account, host string, force bool) (domain.Identity, error) {
	t.Helper()
	cp.Response.AccountID, cp.Response.HostID = account, host
	return ids.Register(context.Background(), app.IdentitiesRegisterInput{RegisterInput: app.RegisterInput{
		Token: validToken, ControlPlaneURL: "https://app.oppenheimer.dev", Name: "mac-studio",
		Facts: json.RawMessage(`{}`), Force: force,
	}})
}

// A machine an older runner paired keeps its one identity in the runner
// home. The migration moves it under its account, keeps its key, and is
// idempotent: run again, or after being cut short, it changes nothing.
func TestMigrateMovesTheOneIdentityUnderItsAccountOnce(t *testing.T) {
	ids, home, cp := newIdentities(t)
	legacy := app.New(app.Options{Store: file.New(home), ControlPlane: cp, Signer: token.New()})
	before := register(t, legacy)
	if _, err := legacy.SetPreferences(map[string]string{"RUNNER_IDLE_STOP": "4h"}); err != nil {
		t.Fatal(err)
	}

	if v, _ := ids.Version(); v != 1 {
		t.Fatalf("layout before = %d, want 1", v)
	}
	migrated, err := ids.Migrate()
	if err != nil || !migrated {
		t.Fatalf("migrate = %v, %v", migrated, err)
	}
	again, err := ids.Migrate()
	if err != nil || again {
		t.Fatalf("second migrate = %v, %v; want a no-op", again, err)
	}
	accounts, _ := ids.Accounts()
	if !slices.Equal(accounts, []string{"acct_01HZ"}) {
		t.Fatalf("accounts = %v", accounts)
	}
	after, err := ids.Primary().Identity()
	if err != nil || after.HostID != before.HostID || after.PublicKey != before.PublicKey ||
		after.Preferences["RUNNER_IDLE_STOP"] != "4h" {
		t.Fatalf("migrated identity = %+v, %v", after, err)
	}
	if _, err := os.Stat(filepath.Join(home, "identities", "acct_01HZ", "host.key")); err != nil {
		t.Fatalf("key not moved: %v", err)
	}
	// Kept until the new layout has served a link: a rollback still runs.
	if _, err := os.Stat(filepath.Join(home, "config.json")); err != nil {
		t.Fatalf("legacy config dropped before a link: %v", err)
	}
	if err := ids.DropLegacy(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(home, "config.json")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("legacy config still there after DropLegacy: %v", err)
	}
}

// A layout a newer runner wrote is refused whole, never read in part.
func TestANewerLayoutIsRefused(t *testing.T) {
	ids, home, _ := newIdentities(t)
	if err := os.WriteFile(filepath.Join(home, "identities.json"), []byte(`{"version":3,"accounts":["a"]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := ids.Accounts(); !isCode(err, "PAIR_010") {
		t.Fatalf("accounts = %v, want PAIR_010", err)
	}
	if _, err := ids.Primary().Identity(); err == nil {
		t.Fatal("a newer layout served an identity")
	}
}

// A second account's token adds an identity beside the first: one machine,
// two hosts, two keys. The first keeps the machine's settings.
func TestRegisterAddsAnIdentityForAnotherAccount(t *testing.T) {
	ids, _, cp := newIdentities(t)
	a, err := pairAs(t, ids, cp, "acct_a", "host_a", false)
	if err != nil {
		t.Fatal(err)
	}
	b, err := pairAs(t, ids, cp, "acct_b", "host_b", false)
	if err != nil {
		t.Fatalf("second account refused: %v", err)
	}
	accounts, _ := ids.Accounts()
	if !slices.Equal(accounts, []string{"acct_a", "acct_b"}) {
		t.Fatalf("accounts = %v", accounts)
	}
	if a.PublicKey == b.PublicKey {
		t.Fatal("two accounts share one key")
	}
	primary, _ := ids.Primary().Identity()
	if primary.HostID != "host_a" {
		t.Fatalf("primary = %s, want the first paired", primary.HostID)
	}
}

// The same account paired twice would be two hosts for one account: it is
// refused, the duplicate the token made revoked at once, unless --force.
func TestRegisterRefusesTheSameAccountUnlessForced(t *testing.T) {
	ids, _, cp := newIdentities(t)
	if _, err := pairAs(t, ids, cp, "acct_a", "host_a", false); err != nil {
		t.Fatal(err)
	}
	_, err := pairAs(t, ids, cp, "acct_a", "host_a2", false)
	if !isCode(err, "PAIR_002") {
		t.Fatalf("same account again = %v, want PAIR_002", err)
	}
	if len(cp.Revoked) != 1 {
		t.Fatalf("revoked %d hosts, want the duplicate revoked", len(cp.Revoked))
	}
	if kept, _ := ids.Primary().Identity(); kept.HostID != "host_a" {
		t.Fatalf("kept %s, want the existing pairing", kept.HostID)
	}

	if _, err := pairAs(t, ids, cp, "acct_a", "host_a3", true); err != nil {
		t.Fatalf("forced re-pair: %v", err)
	}
	accounts, _ := ids.Accounts()
	if got, _ := ids.Primary().Identity(); got.HostID != "host_a3" || len(accounts) != 1 {
		t.Fatalf("after --force: %s, %v", got.HostID, accounts)
	}
}

// Naming the account up front refuses before the token is spent.
func TestRegisterNamingAPairedAccountSpendsNoToken(t *testing.T) {
	ids, _, cp := newIdentities(t)
	if _, err := pairAs(t, ids, cp, "acct_a", "host_a", false); err != nil {
		t.Fatal(err)
	}
	spent := len(cp.Requests)
	_, err := ids.Register(context.Background(), app.IdentitiesRegisterInput{Account: "acct_a", RegisterInput: app.RegisterInput{
		Token: validToken, ControlPlaneURL: "https://app.oppenheimer.dev", Name: "mac",
	}})
	if !isCode(err, "PAIR_002") || len(cp.Requests) != spent {
		t.Fatalf("err = %v, requests %d → %d", err, spent, len(cp.Requests))
	}
}

// Unpairing one account leaves the other's identity, and the machine's
// settings move to the one that is now first.
func TestUnpairKeepsTheOtherAccountAndTheMachineSettings(t *testing.T) {
	ids, home, cp := newIdentities(t)
	if _, err := pairAs(t, ids, cp, "acct_a", "host_a", false); err != nil {
		t.Fatal(err)
	}
	if _, err := ids.Primary().SetPreferences(map[string]string{"RUNNER_IDLE_STOP": "2h"}); err != nil {
		t.Fatal(err)
	}
	if _, err := pairAs(t, ids, cp, "acct_b", "host_b", false); err != nil {
		t.Fatal(err)
	}

	result, err := ids.Unpair(context.Background(), "acct_a")
	if err != nil || !result.Revoked() {
		t.Fatalf("unpair = %+v, %v", result, err)
	}
	accounts, _ := ids.Accounts()
	if !slices.Equal(accounts, []string{"acct_b"}) {
		t.Fatalf("accounts = %v", accounts)
	}
	b, _ := ids.Primary().Identity()
	if b.HostID != "host_b" || b.Preferences["RUNNER_IDLE_STOP"] != "2h" {
		t.Fatalf("new primary = %+v", b)
	}
	if _, err := os.Stat(filepath.Join(home, "identities", "acct_a")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("unpaired identity's folder still there: %v", err)
	}
	if _, err := ids.Unpair(context.Background(), "acct_a"); !isCode(err, "PAIR_011") {
		t.Fatalf("unpair of a gone account = %v, want PAIR_011", err)
	}
}

func isCode(err error, code string) bool {
	var pe *problem.Error
	return errors.As(err, &pe) && pe.Code == code
}
