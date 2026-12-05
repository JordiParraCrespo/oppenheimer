package link

import "sync"

// Stream is the host's end of one attachment the relay opened: a terminal, a
// port's tunnel, a device's screen. Its owner keeps the concrete type; the
// table routes the relay's credit to it, and stops it when its link drops.
type Stream interface {
	Credit(bytes int)
	// Stop ends the stream without telling the relay, which already knows.
	Stop()
}

// FrameSink is a stream that takes the relay's binary frames under its id
// itself, as a Tunnel does, so the dispatcher needs no stream's concrete type.
type FrameSink interface {
	Frame(bytes []byte)
}

var _ FrameSink = (*Tunnel)(nil)

// Streams is the host's open attachments, by id, and the link they belong
// to. An attachment id belongs to the link that allocated it: one opened for
// a link that dropped meanwhile is refused, and a drop takes every open one
// with it, so the browsers reattach through the next link with fresh ids.
//
// Everything that decides whether an attachment is live happens under one
// lock: the link's epoch, the table, the dials still running, and what
// arrived for an attachment before it was open. Split across locks, a
// stream added between a drop's drain and its epoch change would outlive
// its link, and a resize would fall between the check that the terminal is
// not open yet and the open that should have applied it.
type Streams struct {
	mu    sync.Mutex
	epoch uint64
	up    bool
	open  map[uint32]Stream
	// dialing holds the attachments still being dialled, true once the relay
	// hung one up meanwhile: the dial sees it and closes what it opened.
	dialing map[uint32]bool
	// held is what arrived for an attachment before it was open, kept for
	// the open to take.
	held map[uint32]any
}

// Connected starts epoch's link.
func (s *Streams) Connected(epoch uint64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.epoch, s.up = epoch, true
}

// Disconnected ends the link and empties the table. It answers what was
// open, for the caller to stop.
func (s *Streams) Disconnected() []Stream {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.up = false
	open := make([]Stream, 0, len(s.open))
	for _, st := range s.open {
		open = append(open, st)
	}
	s.open = nil
	return open
}

// Epoch is the epoch of the link that is up, or of the last one.
func (s *Streams) Epoch() uint64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.epoch
}

// Live reports whether epoch's link is the one up.
func (s *Streams) Live(epoch uint64) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.up && s.epoch == epoch
}

// Add opens st under id for epoch's link. It answers false, adding nothing,
// when that link is gone; otherwise the stream it replaced under the same id,
// if any, and what was held for id, which it takes.
func (s *Streams) Add(id uint32, epoch uint64, st Stream) (previous Stream, held any, ok bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.up || s.epoch != epoch {
		return nil, nil, false
	}
	if s.open == nil {
		s.open = map[uint32]Stream{}
	}
	previous = s.open[id]
	s.open[id] = st
	held = s.held[id]
	delete(s.held, id)
	return previous, held, true
}

// Hold keeps v for id until its open takes it, and reports whether it did:
// for an id already open there is nothing to wait for. A later Hold replaces
// an earlier one.
func (s *Streams) Hold(id uint32, v any) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, open := s.open[id]; open {
		return false
	}
	if s.held == nil {
		s.held = map[uint32]any{}
	}
	s.held[id] = v
	return true
}

// Dialing marks id as being dialled, so a hang-up that overtakes the dial is
// not lost.
func (s *Streams) Dialing(id uint32) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.dialing == nil {
		s.dialing = map[uint32]bool{}
	}
	s.dialing[id] = false
}

// Dialed opens a dialled stream for epoch's link, unless the relay hung it
// up while it was dialled or that link is gone: then it adds nothing and
// answers false, for the caller to close what it dialled.
func (s *Streams) Dialed(id uint32, epoch uint64, st Stream) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	hungUp := s.dialing[id]
	delete(s.dialing, id)
	if hungUp || !s.up || s.epoch != epoch {
		return false
	}
	if s.open == nil {
		s.open = map[uint32]Stream{}
	}
	s.open[id] = st
	return true
}

// DialFailed forgets a dial that opened nothing.
func (s *Streams) DialFailed(id uint32) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.dialing, id)
}

// HangUp is the relay hanging id up: a dial still running is told, and an
// open stream of the kind owns accepts is taken out of the table and
// answered, for the caller to stop.
func (s *Streams) HangUp(id uint32, owns func(Stream) bool) (Stream, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, dialing := s.dialing[id]; dialing {
		s.dialing[id] = true
	}
	return s.take(id, owns)
}

// Get is the stream open under id, or nil.
func (s *Streams) Get(id uint32) Stream {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.open[id]
}

// Credit hands the relay's credit to the stream open under id, whatever its
// kind: every stream in the table is paced by the same message.
func (s *Streams) Credit(id uint32, bytes int) {
	if st := s.Get(id); st != nil {
		st.Credit(bytes)
	}
}

// Take takes the stream under id out of the table and answers it, when it is
// of the kind owns accepts: a close for one kind of attachment never ends
// another kind's under the same id.
func (s *Streams) Take(id uint32, owns func(Stream) bool) (Stream, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.take(id, owns)
}

func (s *Streams) take(id uint32, owns func(Stream) bool) (Stream, bool) {
	st, ok := s.open[id]
	if !ok || !owns(st) {
		return nil, false
	}
	delete(s.open, id)
	return st, true
}

// Release takes st out of the table if it is still the stream under id, and
// reports whether it was, so only one caller goes on to close it.
func (s *Streams) Release(id uint32, st Stream) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.open[id] != st {
		return false
	}
	delete(s.open, id)
	return true
}

// Each calls fn for every open stream, under the table's lock: fn only
// reads, and never calls back into the table.
func (s *Streams) Each(fn func(id uint32, st Stream)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for id, st := range s.open {
		fn(id, st)
	}
}
