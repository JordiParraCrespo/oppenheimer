// Package ports wires a session's forwarded ports: the listeners its own
// processes hold, reached from the host's loopback for the console's preview.
package ports

import (
	"log/slog"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports/adapters/lsof"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports/adapters/procfs"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports/app"
)

// Deps are what the module is built from.
type Deps struct {
	// OS is the host's platform, as runtime.GOOS names it: how a process's
	// sockets are read differs on each.
	OS string
}

// Module is the sessions' ports. The zero value is a host that offers none.
type Module struct {
	Service *app.Service
}

// New builds the module, which offers nothing on a platform where the runner
// cannot tell which process holds a socket.
func New(d Deps) Module {
	switch d.OS {
	case "linux":
		return Module{Service: app.New(app.Options{Listeners: procfs.Listeners{}})}
	case "darwin":
		return Module{Service: app.New(app.Options{Listeners: lsof.Listeners{}})}
	default:
		return Module{}
	}
}

// Route takes the ports' messages off the link.
func (m Module) Route(port link.Port, logger *slog.Logger) link.Route {
	return linkhandler.New(m.Service, port, logger)
}
