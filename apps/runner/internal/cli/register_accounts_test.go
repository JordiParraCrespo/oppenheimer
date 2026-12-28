package cli_test

import (
	"bytes"
	"context"
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	hostfake "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"

	hostapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"

	pairfile "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/file"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/memory"

	pairtoken "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/token"

	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"

	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// The install command run on a machine another account already paired adds
// this account as a host of its own, and run again for the same account
// keeps that pairing: the installer never replaces one account's host with
// another's, nor makes two hosts for one account.
func TestTheInstallCommandAddsAnAccountToAPairedMachine(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, ".oppenheimer")
	workspaces := filepath.Join(root, "workspaces")
	cp := memory.New()
	identities := pairapp.NewIdentities(pairapp.IdentitiesOptions{
		Registry: pairfile.NewRegistry(home), ControlPlane: cp, Signer: pairtoken.New(),
	})
	sessions, err := sessionsapp.New(sessionsapp.Options{
		Terminals: fake.NewTerminals(), Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Places: fake.NewPlaces(), Layout: sessionsdomain.Layout{Root: workspaces},
	})
	if err != nil {
		t.Fatal(err)
	}
	app := &cli.App{
		Paths:      layout.Paths{Home: home, UserHome: root, Workspaces: workspaces, WorkspacesSource: "default"},
		Identities: identities, Pairing: identities.Primary(), Sessions: sessions,
		Host: hostapp.New(hostapp.Options{Prober: hostfake.New(), WorkspaceRoot: workspaces}),
	}
	install := func(account string) (string, error) {
		cp.Response.AccountID, cp.Response.HostID = account, "host_"+account
		var out bytes.Buffer
		err := app.Register(context.Background(), &out, cli.RegisterOptions{
			Token: "opr_reg_0123456789abcdef0123", URL: "https://cp.example.test", AllowContainer: true,
			KeepExisting: true, Channel: "stable",
		})
		return out.String(), err
	}

	if _, err := install("acct_a"); err != nil {
		t.Fatal(err)
	}
	out, err := install("acct_b")
	if err != nil {
		t.Fatalf("a second account's install command failed: %v", err)
	}
	if !strings.Contains(out, "acct_b") {
		t.Fatalf("output does not say the account was added:\n%s", out)
	}
	out, err = install("acct_b")
	if err != nil || !strings.Contains(out, "keeping it") || !strings.Contains(out, "second host was revoked") {
		t.Fatalf("running the same install again = %v:\n%s", err, out)
	}
	accounts, _ := identities.Accounts()
	if !slices.Equal(accounts, []string{"acct_a", "acct_b"}) {
		t.Fatalf("accounts = %v, want each account once", accounts)
	}
	if len(cp.Revoked) != 1 {
		t.Fatalf("revoked %d hosts; the repeat's duplicate must be revoked", len(cp.Revoked))
	}

	// A duplicate the control plane would not revoke is said to stay, never
	// said to be gone.
	cp.RevokeErr = errors.New("control plane unreachable")
	out, err = install("acct_b")
	if err != nil || strings.Contains(out, "was revoked") || !strings.Contains(out, "could not be revoked") {
		t.Fatalf("a failed revoke reads as = %v:\n%s", err, out)
	}
}
