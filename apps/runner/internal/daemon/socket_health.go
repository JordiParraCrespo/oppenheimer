package daemon

import (
	"context"
	"net/http"
	"runtime/pprof"
	"slices"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/doctor"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/packages/go/httpx"
)

// healthRoutes are what `runner doctor` asks a running daemon.
func (d *Daemon) healthRoutes(router *httpx.Router) {
	router.HandleFunc("GET /v1/health", func(w http.ResponseWriter, r *http.Request) error {
		return httpx.WriteJSON(w, http.StatusOK, d.health(r.Context(), ""))
	})
	// What every goroutine is at, for a report on a runner that is stuck.
	router.HandleFunc("GET /v1/goroutines", func(w http.ResponseWriter, _ *http.Request) error {
		var stacks strings.Builder
		if err := pprof.Lookup("goroutine").WriteTo(&stacks, 1); err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, map[string]string{"goroutines": stacks.String()})
	})
}

// health is this host as the doctor finds it, asked from inside the runner:
// for one account, nothing of the others paired with the machine, or for
// whoever is on the machine when account is empty.
func (d *Daemon) health(ctx context.Context, account string) doctor.Report {
	self := doctor.Runner{
		Version: d.Version, Started: d.started, Installed: d.Installed,
		Links: func() []doctor.Link { return d.links.standing(account) }, Saves: d.Sessions.SavesFailing,
	}
	host := doctor.Host{
		Paths: d.Paths, Machine: d.Host, Service: d.Service, Identities: d.Identities, Updates: d.Recovery, Account: account,
	}
	return doctor.Examine(ctx, d.Version, true, append(self.Checks(), host.Checks()...))
}

// standing is how each account's link stands, in the accounts' order, or only
// that of account when it is not empty.
func (l *accountLinks) standing(only string) []doctor.Link {
	l.mu.Lock()
	defer l.mu.Unlock()
	var all []doctor.Link
	for account, h := range l.links {
		client, ok := h.client.(interface{ State() link.State })
		if !ok || only != "" && account != only {
			continue
		}
		state, why := client.State(), ""
		if state.Err != nil {
			why = state.Err.Error()
		}
		all = append(all, doctor.Link{Account: account, Up: state.Up, Since: state.Since, Error: why})
	}
	slices.SortFunc(all, func(a, b doctor.Link) int { return strings.Compare(a.Account, b.Account) })
	return all
}
