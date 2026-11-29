package linkhandler

import (
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link/linktest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/domain"
)

// The numbers that moved to another phone reach the control plane as one
// whatsapp.identities frame, in UTC. Breaks if the move of the owner's number
// never leaves the host, so a SIM in someone else's phone drives the bots.
func TestIdentitiesGoOnTheLinkAsOneFrame(t *testing.T) {
	port := linktest.NewPort()
	at := time.Date(2026, 11, 29, 13, 0, 0, 0, time.FixedZone("CET", 3600))
	publisher{port: port}.Identities([]domain.IdentityChange{{Phone: "34600999888@s.whatsapp.net", At: at}})
	if len(port.Sent()) != 1 {
		t.Fatalf("sent %d frames", len(port.Sent()))
	}
	frame, ok := port.Sent()[0].(link.WhatsappIdentities)
	if !ok || frame.Type != link.TypeWhatsappIdentities || len(frame.Changes) != 1 {
		t.Fatalf("sent %#v", port.Sent()[0])
	}
	if frame.Changes[0].Phone != "34600999888@s.whatsapp.net" || !frame.Changes[0].At.Equal(at) || frame.Changes[0].At.Location() != time.UTC {
		t.Fatalf("change %#v", frame.Changes[0])
	}
}
