package daemon

import (
	"context"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// spawnTimeout bounds how long an agent's `runner sessions run` waits on the
// control plane for its child. The control plane may still make the child
// after it, so a timeout is the agent's to read, never a reason to make the
// child here as well.
const spawnTimeout = 20 * time.Second

// parentUnknownCode is the control plane not holding the parent (a session
// it never made, or one on another host): the child is then made here alone.
const parentUnknownCode = "SESSIONS_001"

// spawnBroker asks the control plane for an agent's child on the link
// (`session.spawn`) and matches its answer, `session.spawned` or a
// `command.failed` naming the ask, back to the agent waiting on it.
type spawnBroker struct {
	client sender

	mu      sync.Mutex
	waiting map[string]chan spawnReply // request id → the ask waiting on it
}

type spawnReply struct {
	sessionID string
	code      string
	detail    string
}

func newSpawnBroker(client sender) *spawnBroker {
	return &spawnBroker{client: client, waiting: map[string]chan spawnReply{}}
}

// Spawn implements sessionsapp.Spawner.
func (b *spawnBroker) Spawn(ctx context.Context, ask sessionsapp.SpawnAsk) (string, error) {
	requestID, err := newRequestID()
	if err != nil {
		return "", err
	}
	reply := make(chan spawnReply, 1)
	b.mu.Lock()
	b.waiting[requestID] = reply
	b.mu.Unlock()
	defer func() {
		b.mu.Lock()
		delete(b.waiting, requestID)
		b.mu.Unlock()
	}()

	if err := b.client.Send(link.SessionSpawn{
		Type: "session.spawn", RequestID: requestID, ParentSessionID: ask.Parent,
		Agent: ask.Agent, Prompt: ask.Task, Name: ask.Name, Folder: ask.Folder,
		GithubRepoID: ask.GithubRepoID, BaseBranch: ask.BaseBranch, StartCommit: ask.StartCommit,
		OutliveParent: ask.OutliveParent, Quiet: ask.Quiet, Keep: ask.Keep,
	}); err != nil {
		// Never sent, so the control plane cannot have made it.
		return "", sessionsapp.ErrSpawnUnanswered
	}
	ctx, cancel := context.WithTimeout(ctx, spawnTimeout)
	defer cancel()
	select {
	case <-ctx.Done():
		return "", sessionsdomain.ErrChildRefused.WithDetail("the control plane did not answer in %s; `runner sessions children` shows whether the child started", spawnTimeout)
	case got := <-reply:
		switch {
		case got.code == parentUnknownCode:
			return "", sessionsapp.ErrSpawnUnanswered
		case got.code != "":
			return "", sessionsdomain.ErrChildRefused.WithDetail("%s: %s", got.code, got.detail)
		default:
			return got.sessionID, nil
		}
	}
}

// Spawned is `session.spawned` from the link.
func (b *spawnBroker) Spawned(m link.SessionSpawned) {
	b.deliver(m.RequestID, spawnReply{sessionID: m.SessionID})
}

// Refuse is a `command.failed` whose command id was a spawn; false when it
// names none.
func (b *spawnBroker) Refuse(requestID, code, detail string) bool {
	return b.deliver(requestID, spawnReply{code: code, detail: detail})
}

func (b *spawnBroker) deliver(requestID string, reply spawnReply) bool {
	b.mu.Lock()
	waiting, ok := b.waiting[requestID]
	b.mu.Unlock()
	if !ok {
		return false
	}
	select {
	case waiting <- reply:
	default:
	}
	return true
}
