// Package pairing wires the accounts this machine is paired with: one identity
// each, its key and its settings in the runner's home.
package pairing

import (
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/controlplane"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/file"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/token"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
)

// Deps are what the module is built from.
type Deps struct {
	// Home is the runner's own folder, which the identities are kept in.
	Home string
	// UserAgent names this runner to the control plane.
	UserAgent string
}

// Module is the accounts this machine is paired with.
type Module struct {
	Identities *app.Identities
}

// New builds the module. Nothing is read until an identity is asked for.
func New(d Deps) Module {
	return Module{Identities: app.NewIdentities(app.IdentitiesOptions{
		Registry:     file.NewRegistry(d.Home),
		ControlPlane: controlplane.New(controlplane.Options{UserAgent: d.UserAgent}),
		Signer:       token.New(),
		Unsealer:     token.Unsealer{},
	})}
}
