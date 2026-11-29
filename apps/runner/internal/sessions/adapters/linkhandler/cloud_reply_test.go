package linkhandler

import (
	"context"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// fakeReplier records what it was asked to send.
type fakeReplier struct{ sent []string }

func (f *fakeReplier) Send(_ context.Context, cloudSessionID, text string) error {
	f.sent = append(f.sent, cloudSessionID+": "+text)
	return nil
}

func replyHarness(t *testing.T) (*Handler, *fakeReplier, *sentPort) {
	t.Helper()
	replier := &fakeReplier{}
	port := &sentPort{}
	return New(Options{Replier: replier}, port), replier, port
}

// sentPort is the link as the handler sees it: what it sends, in order.
type sentPort struct{ sent []any }

func (p *sentPort) Send(message any) error { p.sent = append(p.sent, message); return nil }
func (p *sentPort) Fail(commandID string, err error) {
	code := ""
	if pe := problem.From(err); pe != nil {
		code = pe.Code
	}
	p.sent = append(p.sent, link.CommandFailed{Type: "command.failed", CommandID: commandID, Code: code})
}
func (p *sentPort) Run(_ string, job func()) { job() }
func (p *sentPort) Life() context.Context    { return context.Background() }
func (p *sentPort) Streams() *link.Streams   { return &link.Streams{} }
func (p *sentPort) SendFrame(context.Context, uint32, []byte) error {
	return nil
}

var reply = link.CloudReply{
	Type: link.TypeCloudReply, CommandID: "c-1",
	CloudSessionID: "session_014a8EH8DJs95X1iK8ZH9Y82", Text: "Now tag the release",
}

func TestCloudReplyIsSentAndConfirmed(t *testing.T) {
	h, replier, port := replyHarness(t)
	h.CloudReply(context.Background(), reply, time.Now())

	if len(replier.sent) != 1 || replier.sent[0] != "session_014a8EH8DJs95X1iK8ZH9Y82: Now tag the release" {
		t.Fatalf("sent = %v", replier.sent)
	}
	if got, ok := port.sent[0].(link.CloudReplied); !ok || got.CommandID != "c-1" {
		t.Fatalf("answer = %+v", port.sent)
	}
}

// A reply that waited its whole budget behind another to the same session
// is refused unsent, so the control plane, which stops waiting at 60 s,
// hears before it would have to count the message as maybe sent.
func TestCloudReplyThatWaitedPastItsBudgetIsRefusedUnsent(t *testing.T) {
	h, replier, port := replyHarness(t)
	h.CloudReply(context.Background(), reply, time.Now().Add(-cloudReplyBudget))

	if len(replier.sent) != 0 {
		t.Fatalf("sent = %v, want nothing", replier.sent)
	}
	got, ok := port.sent[0].(link.CommandFailed)
	if !ok || got.CommandID != "c-1" || got.Code != domain.ErrCloudReply.Code {
		t.Fatalf("answer = %+v, want SESS_020", port.sent)
	}
}
