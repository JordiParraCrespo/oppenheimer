// Package service wires the runner's own service unit: the init system that
// keeps it alive on this host.
package service

import (
	"path/filepath"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/adapters/launchd"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/adapters/systemd"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/domain"
)

// Deps are what the module is built from.
type Deps struct {
	// OS is the host's platform, as runtime.GOOS names it: it decides the
	// init system.
	OS string
	// Home is the folder the user's units live under, and UID the user's
	// numeric id, which launchctl addresses them by.
	Home string
	UID  int
	// Unit is the unit this host would install.
	Unit domain.Unit
}

// Module is the runner's service unit. On a platform with no init system it
// knows, every use case of Service answers SVC_001.
type Module struct {
	Service *app.Service
}

// New builds the module.
func New(d Deps) Module {
	var manager app.Manager
	switch d.OS {
	case "darwin":
		manager = launchd.New(launchd.Options{Dir: filepath.Join(d.Home, "Library", "LaunchAgents"), UID: d.UID})
	case "linux":
		manager = systemd.New(systemd.Options{Dir: filepath.Join(d.Home, ".config", "systemd", "user"), User: d.Unit.User})
	}
	return Module{Service: app.New(app.Options{Manager: manager, Unit: d.Unit})}
}
