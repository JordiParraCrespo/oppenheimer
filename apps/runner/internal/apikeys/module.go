// Package apikeys is the bounded context that issues and verifies the
// credentials every other route is protected by.
package apikeys

import (
	"log/slog"
	"time"

	httpadapter "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/apikeys/adapters/http"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/apikeys/adapters/memory"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/apikeys/app"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
	"github.com/jordiparracrespo/oppenheimer/packages/go/httpx"
)

// Module bundles the context's wiring. The composition root builds one and
// mounts it.
type Module struct {
	Service *app.Service
	handler *httpadapter.Handler
}

// Deps are what the module is built from.
type Deps struct {
	BootstrapKey string
	// Issuer is nil when service tokens are disabled.
	Issuer   app.TokenIssuer
	TokenTTL time.Duration
	Problems *problem.Writer
	Logger   *slog.Logger
	// Repository defaults to the in-memory store.
	Repository app.Repository //exhaustruct:optional
}

// New wires the context with its default adapters.
func New(d Deps) *Module {
	repo := d.Repository
	if repo == nil {
		repo = memory.New()
	}
	svc := app.New(app.Options{
		Repository:   repo,
		BootstrapKey: d.BootstrapKey,
		Issuer:       d.Issuer,
		TokenTTL:     d.TokenTTL,
		Logger:       d.Logger.With(slog.String("module", "apikeys")),
	})
	return &Module{Service: svc, handler: httpadapter.New(svc, d.Problems)}
}

// Mount registers the REST routes on an authenticated router.
func (m *Module) Mount(r *httpx.Router) {
	m.handler.Mount(r)
}
