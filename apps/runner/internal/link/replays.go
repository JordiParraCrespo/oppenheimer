package link

import "sync"

// ReplaysRemembered is how many answers a runner gives again by command id.
const ReplaysRemembered = 256

// Replays is the answers to the latest commands that act (a run, a drive),
// by command id. The control plane sends the same id again when it retries
// one approved call (a worker that crashed after the host acted), and that
// id is answered from here instead of acting a second time. A retry that
// arrives while the first is still going waits behind it on the same lane,
// then finds it here. The zero value is ready to use.
type Replays[T any] struct {
	mu      sync.Mutex
	answers map[string]T
	order   []string
}

// Get is the answer already given to commandID, if one was.
func (r *Replays[T]) Get(commandID string) (T, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	answer, ok := r.answers[commandID]
	return answer, ok
}

// Put remembers answer as the one given to commandID.
func (r *Replays[T]) Put(commandID string, answer T) {
	r.PutWithin(commandID, answer, ReplaysRemembered)
}

// PutWithin is Put for answers kept fewer at a time: a large one (a
// screenshot) is remembered only among the latest limit.
func (r *Replays[T]) PutWithin(commandID string, answer T, limit int) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.answers == nil {
		r.answers = map[string]T{}
	}
	if _, ok := r.answers[commandID]; ok {
		return
	}
	r.answers[commandID] = answer
	r.order = append(r.order, commandID)
	if len(r.order) > limit {
		delete(r.answers, r.order[0])
		r.order = r.order[1:]
	}
}
