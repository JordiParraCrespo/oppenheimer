// Package telegram wires the host's Telegram bot: one bot per account, its
// token in the runner's state directory, the messages it receives handed to
// the control plane over the link.
package telegram

import (
	"log/slog"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/telegram/adapters/botapi"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/telegram/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/telegram/app"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/lifecycle"
)

// Deps are what the module is built from.
type Deps struct {
	// Dir is the account's own folder for the bot's state.
	Dir    string
	Logger *slog.Logger
}

// Module is one account's bot. The zero value is a host that offers none.
type Module struct {
	Service *app.Service
}

// New builds the module. Nothing is read
// until its part starts.
func New(d Deps) Module {
	return Module{Service: app.New(app.Options{
		API:    botapi.NewClient("", nil),
		Store:  botapi.NewStore(d.Dir, d.Logger),
		Logger: d.Logger,
	})}
}

// Route takes the bot's messages off the link, which it reports to from
// then on, and returns the part that keeps the bot polling.
func (m Module) Route(port link.Port) (link.Route, lifecycle.Part) {
	h := linkhandler.New(m.Service, port)
	return h, lifecycle.Part{Name: "telegram", Start: h.Start, Run: h.Run}
}
