// Package updates wires how the runner keeps itself on the current signed
// release: the versions kept on disk, the release it follows and the record of
// an update still waiting for its health gate.
package updates

import (
	"net/http"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/adapters/binaries"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/adapters/release"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/adapters/state"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/app"
)

// downloadTimeout bounds one release's download.
const downloadTimeout = 10 * time.Minute

// Deps are what the module is built from.
type Deps struct {
	// BinDir holds the versions and the `current` link; Bundle is the app
	// bundle's name there on macOS, empty for a bare binary.
	BinDir, Bundle string
	// StateDir holds the record of the last update.
	StateDir string
	// Version is the running binary's.
	Version string
	// Restarter restarts the service, which is how a new binary starts
	// running.
	Restarter app.Restarter
	// Follows is the release line this host is on; nil is a host that is not
	// paired, which has none.
	Follows *ReleaseLine
}

// ReleaseLine is where releases come from and which one this host takes, as
// its identity says.
type ReleaseLine struct {
	BaseURL string
	Channel string
	// Pinned is the one version the host stays on now, empty when it is held
	// to none.
	Pinned func() string
}

// Binaries is the versions of the runner on this host's disk.
type Binaries = binaries.Store

// Module is the runner's updates.
type Module struct {
	// Service is nil on a host that follows no release line.
	Service *app.Service
	// Recovery counts a start and goes back to the version before, which
	// needs no release line: a new version whose own fault is that the
	// identity does not read is still rolled back.
	Recovery *app.Service
	Binaries *Binaries
}

// New builds the module.
func New(d Deps) (Module, error) {
	store, err := binaries.New(binaries.Options{
		Dir: d.BinDir, Name: "runner", Bundle: d.Bundle, HTTP: &http.Client{Timeout: downloadTimeout},
	})
	if err != nil {
		return Module{}, err
	}
	opts := app.Options{Binaries: store, Restarter: d.Restarter, State: state.New(d.StateDir), Version: d.Version}
	if d.Follows == nil {
		return Module{Recovery: app.New(opts), Binaries: store}, nil
	}
	opts.Releases = release.New(release.Options{BaseURL: d.Follows.BaseURL})
	opts.Channel, opts.Pinned = d.Follows.Channel, d.Follows.Pinned
	service := app.New(opts)
	return Module{Service: service, Recovery: service, Binaries: store}, nil
}
