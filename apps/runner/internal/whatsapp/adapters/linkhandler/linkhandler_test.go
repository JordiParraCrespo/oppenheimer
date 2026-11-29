package linkhandler

import (
	"context"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/domain"
)

type sentPort struct{ sent []any }

func (p *sentPort) Send(message any) error   { p.sent = append(p.sent, message); return nil }
func (p *sentPort) Fail(string, error)       {}
func (p *sentPort) Run(_ string, job func()) { job() }
func (p *sentPort) Life() context.Context    { return context.Background() }
func (p *sentPort) Streams() *link.Streams   { return &link.Streams{} }
func (p *sentPort) SendFrame(context.Context, uint32, []byte) error {
	return nil
}

// The numbers that moved to another phone reach the control plane as one
// whatsapp.identities frame, in UTC. Breaks if the move of the owner's number
// never leaves the host, so a SIM in someone else's phone drives the bots.
func TestIdentitiesGoOnTheLinkAsOneFrame(t *testing.T) {
	port := &sentPort{}
	at := time.Date(2026, 11, 29, 13, 0, 0, 0, time.FixedZone("CET", 3600))
	publisher{port: port}.Identities([]domain.IdentityChange{{Phone: "34600999888@s.whatsapp.net", At: at}})
	if len(port.sent) != 1 {
		t.Fatalf("sent %d frames", len(port.sent))
	}
	frame, ok := port.sent[0].(link.WhatsappIdentities)
	if !ok || frame.Type != link.TypeWhatsappIdentities || len(frame.Changes) != 1 {
		t.Fatalf("sent %#v", port.sent[0])
	}
	if frame.Changes[0].Phone != "34600999888@s.whatsapp.net" || !frame.Changes[0].At.Equal(at) || frame.Changes[0].At.Location() != time.UTC {
		t.Fatalf("change %#v", frame.Changes[0])
	}
}
