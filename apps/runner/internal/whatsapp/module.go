// Package whatsapp wires the host's WhatsApp linked device: one device per
// account, its keys in the runner's state directory, the messages it receives
// handed to the control plane over the link.
package whatsapp

import (
	"log/slog"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/adapters/whatsmeow"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/app"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/lifecycle"
)

// Deps are what the module is built from.
type Deps struct {
	// Dir is the account's own folder for the device's state.
	Dir    string
	Logger *slog.Logger
}

// Module is one account's device. The zero value is a host that offers none.
type Module struct {
	Service *app.Service
}

// New builds the module. Nothing is opened
// until its part runs.
func New(d Deps) Module {
	device := whatsmeow.New(whatsmeow.Options{Dir: d.Dir, Logger: d.Logger})
	return Module{Service: app.New(app.Options{Device: device, Outbox: device, Kept: device, Logger: d.Logger})}
}

// Route takes the device's messages off the link, which it reports to from
// then on, and returns the part that keeps the device open.
func (m Module) Route(port link.Port) (link.Route, lifecycle.Part) {
	h := linkhandler.New(m.Service, port)
	return h, lifecycle.Part{Name: "whatsapp", Run: h.Run}
}
