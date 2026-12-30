package ports_test

import (
	"slices"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports"
)

// A host whose sockets the runner cannot read offers no ports and still takes
// the messages: naming the capability there gives the console a Browser tab
// that never fills, and a route that is missing or panics on the nil service
// takes the link down with it.
func TestPortsAreOfferedOnlyWhereTheirSocketsCanBeRead(t *testing.T) {
	for os, offered := range map[string]bool{"linux": true, "darwin": true, "plan9": false} {
		route := ports.New(ports.Deps{OS: os}).Route(nil, nil)
		if got := slices.Contains(route.Capabilities(), link.CapabilityPortForward); got != offered {
			t.Errorf("%s names the capability: %v, want %v", os, got, offered)
		}
		if len(route.Takes()) == 0 {
			t.Errorf("%s takes no messages", os)
		}
	}
}
