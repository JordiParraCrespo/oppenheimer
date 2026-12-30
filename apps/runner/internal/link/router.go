package link

import (
	"encoding/json"
	"errors"
	"fmt"
)

// Body is a message's struct, which knows the type it travels under.
type Body interface {
	MessageType() string
}

// Take is one kind of message and what is done with it.
type Take struct {
	messageType string
	handle      func(raw json.RawMessage) error
}

// On takes every message of T's type. handle runs on the link's read loop,
// which is what takes the pongs: anything slower than a map lookup goes to a
// lane or a goroutine of its own.
func On[T Body](handle func(T)) Take {
	var body T
	return Take{messageType: body.MessageType(), handle: func(raw json.RawMessage) error {
		var body T
		if err := json.Unmarshal(raw, &body); err != nil {
			return err
		}
		handle(body)
		return nil
	}}
}

// ErrUnknownMessage is a message nothing on this runner takes: the control
// plane is newer, or it did not read this host's capabilities.
var ErrUnknownMessage = errors.New("this runner does not know this message")

// Router hands each message to the one thing that takes it.
type Router struct {
	takes map[string]Take
}

// Add registers takes. Two for one type are a wiring mistake, and panic: the
// second would silently win.
func (r *Router) Add(takes ...Take) {
	if r.takes == nil {
		r.takes = map[string]Take{}
	}
	for _, take := range takes {
		if _, taken := r.takes[take.messageType]; taken {
			panic(fmt.Sprintf("link: %q is taken twice", take.messageType))
		}
		r.takes[take.messageType] = take
	}
}

// Takes reports whether something takes messageType.
func (r *Router) Takes(messageType string) bool {
	_, ok := r.takes[messageType]
	return ok
}

// Dispatch hands msg over. The error is a message nobody took: an unknown one,
// or one whose body does not read.
func (r *Router) Dispatch(msg Message) error {
	take, ok := r.takes[msg.Type]
	if !ok {
		return ErrUnknownMessage
	}
	if err := take.handle(msg.Raw); err != nil {
		return fmt.Errorf("the message does not read: %w", err)
	}
	return nil
}
