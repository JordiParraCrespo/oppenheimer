package link_test

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

func TestARouterHandsAMessageToWhatTakesItsType(t *testing.T) {
	var router link.Router
	var got link.HostExec
	router.Add(
		link.On(func(m link.HostExec) { got = m }),
		link.On(func(link.HostPreflight) { t.Error("another type's taker ran") }),
	)
	raw := json.RawMessage(`{"type":"host.exec","commandId":"c-1","home":"juno"}`)
	if err := router.Dispatch(link.Message{Type: link.TypeHostExec, Raw: raw}); err != nil {
		t.Fatal(err)
	}
	if got.CommandID != "c-1" || got.Home != "juno" {
		t.Fatalf("got %+v", got)
	}
}

// What breaks this: a message dropped without a word, which the control plane
// then waits out.
func TestARouterSaysWhenNothingTookAMessage(t *testing.T) {
	var router link.Router
	router.Add(link.On(func(link.HostExec) { t.Error("a body that does not read was handed over") }))

	if err := router.Dispatch(link.Message{Type: "host.future"}); !errors.Is(err, link.ErrUnknownMessage) {
		t.Fatalf("an unknown message = %v", err)
	}
	raw := json.RawMessage(`{"commandId":7}`)
	if err := router.Dispatch(link.Message{Type: link.TypeHostExec, Raw: raw}); err == nil || errors.Is(err, link.ErrUnknownMessage) {
		t.Fatalf("a body that does not read = %v", err)
	}
}

// Two contexts taking one message is a wiring mistake the second would win.
func TestARouterRefusesASecondTakerForAType(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Error("a second taker was let in")
		}
	}()
	var router link.Router
	router.Add(link.On(func(link.HostExec) {}))
	router.Add(link.On(func(link.HostExec) {}))
}

// What breaks this: a generator that gives a message's struct another
// message's type, so what one context takes arrives at another.
func TestEveryMessageNamesItsOwnType(t *testing.T) {
	for _, messageType := range link.MessageTypes {
		v, ok := link.NewMessage(messageType)
		if !ok {
			t.Fatalf("no struct for %s", messageType)
		}
		body, ok := v.(link.Body)
		if !ok || body.MessageType() != messageType {
			t.Errorf("%s: %T does not name its type", messageType, v)
		}
	}
}
