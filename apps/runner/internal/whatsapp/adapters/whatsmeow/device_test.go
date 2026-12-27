package whatsmeow

import (
	"context"
	"testing"
	"time"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/domain"
)

type unheard struct{ app.Events }

// The device of an account whose link restarts is opened again on the same
// file, so the one before it has to have let the file go. What it is asked
// after that is refused rather than read off a closed file.
func TestACloseLetsTheStoreGo(t *testing.T) {
	ctx, dir := t.Context(), t.TempDir()
	first := New(Options{Dir: dir})
	if _, err := first.Open(ctx, unheard{}); err != nil {
		t.Fatal(err)
	}
	if err := first.Put(ctx, inbound("A")); err != nil {
		t.Fatal(err)
	}
	db := first.db
	first.Close()
	if err := db.PingContext(ctx); err == nil {
		t.Fatal("the store is still open after Close")
	}
	if err := first.Put(ctx, inbound("B")); err == nil {
		t.Fatal("a closed device took a message")
	}
	if _, _, err := first.Send(ctx, "34600333444@s.whatsapp.net", "hi", nil); err == nil {
		t.Fatal("a closed device sent a message")
	}
	if first.life.Err() != context.Canceled {
		t.Fatal("a closed device may still reconnect")
	}

	second := New(Options{Dir: dir})
	defer second.Close()
	if _, err := second.Open(ctx, unheard{}); err != nil {
		t.Fatal(err)
	}
	kept, err := second.Pending(ctx, 10)
	if err != nil || len(kept) != 1 || kept[0].Key != domain.KeyOf("34600333444@s.whatsapp.net", "A") {
		t.Fatalf("kept %v (%v), want the message that waited", kept, err)
	}
}

// A device whose store never opened is closed like any other.
func TestACloseBeforeOpenIsNothing(*testing.T) {
	New(Options{}).Close()
}

// slowEvents is a listener still reading a message when the device is closed.
type slowEvents struct {
	app.Events
	device  *Device
	reading chan struct{}
	proceed chan struct{}
	kept    chan error
}

func (e slowEvents) Received(domain.Received) {
	close(e.reading)
	<-e.proceed
	e.kept <- e.device.Put(context.Background(), inbound("A"))
}

func TestACloseWaitsForTheMessageBeingHandled(t *testing.T) {
	device := New(Options{Dir: t.TempDir()})
	listener := slowEvents{device: device, reading: make(chan struct{}), proceed: make(chan struct{}), kept: make(chan error, 1)}
	if _, err := device.Open(t.Context(), listener); err != nil {
		t.Fatal(err)
	}
	group, sender := types.NewJID("120363000000000000", types.GroupServer), types.NewJID("34600333444", types.DefaultUserServer)
	go device.onEvent(device.current(), &events.Message{
		Info:    types.MessageInfo{ID: "A", PushName: "Ana", MessageSource: types.MessageSource{Chat: group, Sender: sender, IsGroup: true}},
		Message: &waE2E.Message{Conversation: proto.String("hola")},
	})
	<-listener.reading

	closed := make(chan struct{})
	go func() { device.Close(); close(closed) }()
	select {
	case <-closed:
		t.Fatal("the store was closed under a message being handled")
	case <-time.After(50 * time.Millisecond):
	}
	close(listener.proceed)
	if err := <-listener.kept; err != nil {
		t.Fatalf("the message was lost: %v", err)
	}
	<-closed
}

// droppedEvents is a listener still handling a lost connection.
type droppedEvents struct {
	app.Events
	handling chan struct{}
	proceed  chan struct{}
}

func (e droppedEvents) Disconnected() {
	close(e.handling)
	<-e.proceed
}

// What breaks this: replacing the client under the lock its events need to
// finish, which hangs the device until the runner restarts.
func TestAClientIsReplacedWhileItsEventIsBeingHandled(t *testing.T) {
	device := New(Options{Dir: t.TempDir()})
	listener := droppedEvents{handling: make(chan struct{}), proceed: make(chan struct{})}
	if _, err := device.Open(t.Context(), listener); err != nil {
		t.Fatal(err)
	}
	earlier := device.current()
	go earlier.DangerousInternals().DispatchEvent(&events.Disconnected{}) //nolint:staticcheck // the lock it holds while a handler runs is the point
	<-listener.handling

	replaced := make(chan struct{})
	go func() {
		device.mu.Lock()
		retire := device.useClientLocked(device.container.NewDevice())
		device.mu.Unlock()
		retire()
		close(replaced)
	}()
	for device.current() == earlier {
		time.Sleep(time.Millisecond)
	}
	close(listener.proceed)
	select {
	case <-replaced:
	case <-time.After(5 * time.Second):
		t.Fatal("replacing the client hung on its own event")
	}
	device.onEvent(earlier, &events.Disconnected{}) // closes handling twice if handled
	device.Close()
}
