package launchd_test

import (
	"context"
	"os"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/adapters/launchd"
)

type printed string

func (p printed) Run(context.Context, string, ...string) (string, error) { return string(p), nil }

// What breaks this: a job that launchd holds and does not run shown as running,
// by `runner status` and the doctor both.
func TestALoadedJobRunsOnlyWhenLaunchdSaysSo(t *testing.T) {
	for state, want := range map[string]bool{"running": true, "not running": false, "spawn scheduled": false} {
		m := launchd.New(launchd.Options{Dir: t.TempDir(), UID: 501, Commands: printed("\tstate = " + state + "\n")})
		if err := os.WriteFile(m.Path(), nil, 0o600); err != nil {
			t.Fatal(err)
		}
		status, err := m.Status(t.Context())
		if err != nil || !status.Installed || status.Running != want {
			t.Errorf("%s: %+v, %v", state, status, err)
		}
	}
}
