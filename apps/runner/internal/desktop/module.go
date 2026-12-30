// Package desktop wires a host's desktop: the screen-sharing server on its
// loopback, shared with the console when the host's owner turns it on
// (`runner desktop on`), signed in to with credentials that stay on the host.
package desktop

import (
	"log/slog"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop/adapters/coregraphics"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop/adapters/settingsfile"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// Deps are what the module is built from.
type Deps struct {
	// SettingsPath is the file the owner's choice and sign-in are kept in.
	SettingsPath string
}

// Module is the host's desktop. The zero value is a host that offers none.
type Module struct {
	Service *app.Service
}

// New builds the module, with the host's pointer where the platform can read
// it (CoreGraphics, on a Mac).
func New(d Deps) Module {
	file := settingsfile.File{Path: d.SettingsPath}
	opts := app.Options{Settings: file, Secrets: file}
	if reader, err := coregraphics.New(); err == nil {
		opts.Pointer = reader
	}
	return Module{Service: app.New(opts)}
}

// Route takes the desktop's messages off the link.
func (m Module) Route(port link.Port, logger *slog.Logger) link.Route {
	return linkhandler.New(linkhandler.Options{Desktop: m.Service, Logger: logger}, port)
}
