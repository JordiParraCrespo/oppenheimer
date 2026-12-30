package terminal

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A conversation with nothing written yet opens with an empty reset. The
// control plane refuses `entries: null`, so sending one would leave the
// console on the terminal until the agent wrote its first line.
func TestAnEmptyChatResetGoesAsAnEmptyList(t *testing.T) {
	body, err := json.Marshal(attachmentChat(1, app.ChatBatch{Reset: true}))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(body), `"entries":[]`) {
		t.Fatalf("entries are not an empty list: %s", body)
	}
}

// The project's commands go on the wire with the batch, so the console's `/`
// menu can offer them.
func TestAChatResetCarriesTheProjectsCommands(t *testing.T) {
	body, err := json.Marshal(attachmentChat(1, app.ChatBatch{
		Reset:    true,
		Commands: []domain.SlashCommand{{Name: "recap", Kind: domain.SlashCommandSkill, Description: "Close it"}},
	}))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(body), `"commands":[{"name":"recap","kind":"skill","description":"Close it"}]`) {
		t.Fatalf("commands are not on the wire: %s", body)
	}
	body, _ = json.Marshal(attachmentChat(1, app.ChatBatch{Entries: []string{"{}"}}))
	if strings.Contains(string(body), "commands") {
		t.Fatalf("a batch with no commands names them: %s", body)
	}
}

// askingChat is a conversation that says nothing and answers each image asked
// for with as much as an answer may hold.
type askingChat struct{ named chan bool }

func (c askingChat) FollowChat(ctx context.Context, _ string, _, _, _ int, asks app.ChatAsks, _ func(app.ChatBatch) error) error {
	c.named <- asks.Images != nil
	for {
		select {
		case <-ctx.Done():
			return nil
		case ref := <-asks.Images:
			_ = asks.Image(app.ChatImage{Ref: ref, Data: strings.Repeat("a", asks.ImageMax)})
		}
	}
}

// An image the console asks for goes to the chat's follower, and its answer
// back under the same reference; a console that cannot ask leaves the chat to
// carry its previews.
func TestAnImageAskedForIsAnsweredOnTheWire(t *testing.T) {
	hs := newHarness(t, fake.NewPTY(false), nil, nil)
	chat := askingChat{named: make(chan bool, 2)}
	hs.h.opts.Conversations = chat
	attach := map[string]any{
		"commandId": "55555555-5555-4555-8555-555555555555", "sessionId": sessionUnderTest,
		"attachmentId": attachmentUnderTest, "window": 0, "cols": 80, "rows": 24, "chatImages": true,
	}
	hs.send(t, link.TypeSessionAttach, attach)
	if !<-chat.named {
		t.Fatal("the chat was not told its console asks for images")
	}
	hs.send(t, link.TypeAttachmentChatImage, map[string]any{"attachmentId": attachmentUnderTest, "at": 4096, "index": 2, "agentId": "a1"})
	got := waitSent[link.AttachmentChatImageData](t, hs.sent, nil)
	want := link.AttachmentChatImageData{
		Type: link.TypeAttachmentChatImageData, AttachmentID: attachmentUnderTest, At: 4096, Index: 2, AgentID: "a1", Data: strings.Repeat("a", link.ChatImageMaxBytes),
	}
	if got != want {
		t.Fatalf("answered %d bytes for %d/%d of %q, want %d for the image asked for", len(got.Data), got.At, got.Index, got.AgentID, len(want.Data))
	}

	delete(attach, "chatImages")
	attach["attachmentId"] = attachmentUnderTest + 1
	hs.send(t, link.TypeSessionAttach, attach)
	if <-chat.named {
		t.Fatal("a console that never said it asks for images got them named")
	}
}

// tailedChat is a conversation that keeps where its console asks for older
// turns from, and says whether it may ask.
type tailedChat struct {
	tailed chan bool
	before chan int64
}

func (c tailedChat) FollowChat(ctx context.Context, _ string, _, _, _ int, asks app.ChatAsks, _ func(app.ChatBatch) error) error {
	c.tailed <- asks.Older != nil
	select {
	case <-ctx.Done():
	case before := <-asks.Older:
		c.before <- before
	}
	return nil
}

// A console that asks for older turns gets its chat tail first, and its asks
// reach the follower. What breaks this: an attach that drops either, so every
// conversation is sent whole again, or has no way to its earlier turns.
func TestAConsoleThatAsksForOlderTurnsGetsTheTail(t *testing.T) {
	hs := newHarness(t, fake.NewPTY(false), nil, nil)
	chat := tailedChat{tailed: make(chan bool, 2), before: make(chan int64, 1)}
	hs.h.opts.Conversations = chat
	attach := map[string]any{
		"commandId": "55555555-5555-4555-8555-555555555555", "sessionId": sessionUnderTest,
		"attachmentId": attachmentUnderTest, "window": 0, "cols": 80, "rows": 24, "chatTail": true,
	}
	hs.send(t, link.TypeSessionAttach, attach)
	if !<-chat.tailed {
		t.Fatal("the chat was not told its console asks for older turns")
	}
	hs.send(t, link.TypeAttachmentChatOlder, map[string]any{"attachmentId": attachmentUnderTest, "before": 4096})
	if got := <-chat.before; got != 4096 {
		t.Fatalf("asked for the turns before %d, want 4096", got)
	}

	delete(attach, "chatTail")
	attach["attachmentId"] = attachmentUnderTest + 1
	hs.send(t, link.TypeSessionAttach, attach)
	if <-chat.tailed {
		t.Fatal("a console that cannot ask for older turns got only the tail")
	}
}
