package opencode

import (
	"context"
	"maps"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/parts"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/retry"
)

// OpenCode keeps its conversations in a database of its own, whose tables
// move between its versions, so the chat view reads them where OpenCode
// itself promises a shape: the API its TUI serves on a loopback port when it
// is launched with one (domain.AgentServer). The session's conversation is a
// root conversation OpenCode has for the session's directory, touched since
// the session first launched, so neither an older conversation in the same
// folder nor one in another worktree of the same repository (OpenCode keeps
// one store per repository) ever is. Of those, it is the one the session's
// own OpenCode process names on its event stream, which another OpenCode in
// the same folder (a second session started there, or one run by hand) never
// does, so `/new` in the TUI is followed and the other's conversation never
// is (owners, pickConversation).
//
// Each part of a message is sent once it is finished, as a line of the
// transcript the chat already reads (Claude Code's shape, `chat.Entry`):
// the person's words as a user line, a reply or a thought as an assistant
// line, a tool call as `tool_use` once it runs and its result as
// `tool_result` once it ends. OpenCode's tools are given the names the chat
// knows them by (`bash` is `Bash`, `filePath` is `file_path`); one the chat
// does not know keeps its own name.
//
// What it costs OpenCode: one read of the session list and of the last few
// messages per check (`transcript/parts`), only while a browser is attached.

// retryEvery is how soon an event stream that ended is asked for again.
const retryEvery = time.Second

// Conversations is OpenCode's reader under the contract: owners is which
// OpenCode works in which conversation.
type Conversations struct{ owners *owners }

// New reads the conversations of the OpenCode processes the runner launches.
func New() Conversations { return Conversations{owners: newOwners()} }

var (
	_ chat.Follower     = Conversations{}
	_ chat.ServedReader = Conversations{}
)

// Follow implements chat.Follower; a session whose OpenCode was launched with
// no API has no chat.
func (o Conversations) Follow(ctx context.Context, session domain.Session, entryMax, batchMax int, emit func(app.ChatBatch) error) error {
	if session.Launch.Server == nil {
		return app.ErrNoChat
	}
	server := *session.Launch.Server
	parts.Follow(ctx, parts.Options{
		Store: newAPI(server), Since: server.Since, Directory: server.Directory,
		Pick: func(ctx context.Context, roots []parts.Session, shown string) string {
			return pickConversation(roots, o.owners.current(ctx, server), server.Conversation, shown, func(id string) bool {
				return o.owners.others(server.Password, id)
			})
		},
		EntryMax: entryMax, BatchMax: batchMax, Emit: emit,
	})
	return nil
}

// ServedConversation implements chat.ServedReader, through OpenCode's own
// event stream (owners).
func (o Conversations) ServedConversation(ctx context.Context, session domain.Session) string {
	if session.Launch.Server == nil {
		return ""
	}
	return o.owners.served(ctx, *session.Launch.Server)
}

func newAPI(server domain.AgentServer) api {
	return api{base: "http://127.0.0.1:" + strconv.Itoa(server.Port), server: server, http: &http.Client{}}
}

// owners is the conversation each OpenCode process the runner
// launched was last heard working in, by its API's password, which is its
// launch's own. Each one's event stream is listened to from the first time
// the poll loop asks about it (ServedConversation) until it has not asked for
// watchIdle: the session stopped, closed or was launched again under
// another password, whose process is listened to instead. So a session whose
// OpenCode sits idle when the chat is opened still shows its conversation,
// and another session's conversation in the same folder is never taken for
// its own.
type owners struct {
	mu      sync.Mutex
	watches map[string]*process
	// idle is watchIdle, shorter in tests.
	idle time.Duration
}

// process is one OpenCode process listened to.
type process struct {
	// conversation is the one it was last heard working in.
	conversation string
	// heard is what its event stream has named since the last resolve, and
	// when first (in OpenCode's milliseconds).
	heard map[string]int64
	// worked is every conversation it worked in, by when its part of it
	// begins: 0 for all of it, or when it took it over from another process.
	worked map[string]int64
	// lost is what another process took over from it since.
	lost  map[string]bool
	asked time.Time
}

func newProcess(conversation string) *process {
	p := &process{conversation: conversation, heard: map[string]int64{}, worked: map[string]int64{}, lost: map[string]bool{}}
	if conversation != "" {
		p.worked[conversation] = 0
	}
	return p
}

// watchIdle is how long a process is listened to after the poll loop
// last asked about it: a few of its ticks.
const watchIdle = time.Minute

func newOwners() *owners {
	return &owners{watches: map[string]*process{}, idle: watchIdle}
}

// served is the conversation server's process was last heard working in,
// listening to it from now if nobody was, until nobody asks or ctx ends. A
// process not heard from yet is taken to be in the one the session kept
// (server.Conversation). It is the poll loop's ask, and the only one that
// starts a listener.
func (o *owners) served(ctx context.Context, server domain.AgentServer) string {
	o.mu.Lock()
	watch, ok := o.watches[server.Password]
	if !ok {
		watch = newProcess(server.Conversation)
		o.watches[server.Password] = watch
		crash.Go("listening to OpenCode", func() {
			crash.Keep(ctx, "listening to OpenCode", func(ctx context.Context) { o.listen(ctx, server, watch) })
		})
	}
	watch.asked = time.Now()
	o.mu.Unlock()
	return o.current(ctx, server)
}

// current is the conversation server's process was last heard working in,
// taking in what its listener heard since the last ask; "" while nobody
// listens to it. The chat asks it at each check, so `/new` reaches an open
// chat as soon as the listener hears it.
func (o *owners) current(ctx context.Context, server domain.AgentServer) string {
	o.mu.Lock()
	watch, ok := o.watches[server.Password]
	if !ok {
		o.mu.Unlock()
		return ""
	}
	heard := watch.heard
	watch.heard = map[string]int64{}
	o.mu.Unlock()
	if len(heard) == 0 {
		return o.mine(server.Password)
	}
	api := newAPI(server)
	ctx, cancel := context.WithTimeout(ctx, readTimeout)
	defer cancel()
	sessions, err := parts.Roots(ctx, api, server.Since, parts.Directory(server.Directory))
	if err != nil {
		// Asked again on the next tick.
		o.mu.Lock()
		for id, at := range heard {
			watch.heard[id] = at
		}
		o.mu.Unlock()
		return o.mine(server.Password)
	}
	for _, s := range sessions {
		if at, ok := heard[s.ID]; ok {
			o.took(server.Password, s.ID, at)
		}
	}
	if named := parts.Newest(sessions, func(s parts.Session) bool { return heard[s.ID] != 0 }); named != "" {
		o.claim(server.Password, named)
	}
	return o.mine(server.Password)
}

// listen reads server's event stream, reconnecting while OpenCode restarts,
// until nobody has asked about it for o.idle or base ends.
func (o *owners) listen(base context.Context, server domain.AgentServer, watch *process) {
	api := newAPI(server)
	for {
		ctx, cancel := context.WithCancel(base)
		crash.Go("listening to OpenCode's events", func() {
			defer cancel()
			_ = api.Events(ctx, func(conversation string) {
				if conversation == "" {
					return
				}
				o.mu.Lock()
				if _, ok := watch.heard[conversation]; !ok {
					watch.heard[conversation] = time.Now().UnixMilli()
				}
				o.mu.Unlock()
			})
		})
		for alive := true; alive; {
			select {
			case <-ctx.Done():
				alive = false
			case <-time.After(o.idle / 4):
			}
			o.mu.Lock()
			stale := time.Since(watch.asked) > o.idle
			if stale {
				delete(o.watches, server.Password)
			}
			o.mu.Unlock()
			if stale {
				cancel()
				return
			}
		}
		cancel()
		if retry.Wait(base, retryEvery) != nil {
			o.mu.Lock()
			delete(o.watches, server.Password)
			o.mu.Unlock()
			return
		}
	}
}

// claim says server is working in conversation: no other server is anymore.
func (o *owners) claim(server, conversation string) {
	o.mu.Lock()
	defer o.mu.Unlock()
	for other, watch := range o.watches {
		if other != server && watch.conversation == conversation {
			watch.conversation = ""
		}
	}
	if watch, ok := o.watches[server]; ok {
		watch.conversation = conversation
	}
}

// took says server worked in conversation from at on: a process that worked
// in it before has no part in what follows.
func (o *owners) took(server, conversation string, at int64) {
	o.mu.Lock()
	defer o.mu.Unlock()
	watch, ok := o.watches[server]
	if !ok {
		return
	}
	from := int64(0)
	for other, before := range o.watches {
		if _, worked := before.worked[conversation]; worked && other != server {
			delete(before.worked, conversation)
			before.lost[conversation] = true
			from = at
		}
	}
	if _, worked := watch.worked[conversation]; !worked {
		watch.worked[conversation] = from
	}
	delete(watch.lost, conversation)
}

// mine is the conversation server was last heard working in, or "".
func (o *owners) mine(server string) string {
	o.mu.Lock()
	defer o.mu.Unlock()
	if watch, ok := o.watches[server]; ok {
		return watch.conversation
	}
	return ""
}

// others reports whether a server other than server is working in
// conversation.
func (o *owners) others(server, conversation string) bool {
	o.mu.Lock()
	defer o.mu.Unlock()
	for other, watch := range o.watches {
		if other != server && watch.conversation == conversation {
			return true
		}
	}
	return false
}

// pickConversation is the session's conversation among roots, in order:
//
//  1. mine, the one its OpenCode was last heard working in: the TUI is in it,
//     or `/new` made it;
//  2. kept, the one the session kept from that before the runner restarted;
//  3. shown, the one the chat already shows, while no other OpenCode works
//     in it (taken by others);
//  4. the newest one no other OpenCode works in.
//
// So another OpenCode's conversation in the same folder, newer as it may
// be, never replaces the session's own once that is known.
func pickConversation(roots []parts.Session, mine, kept, shown string, taken func(string) bool) string {
	listed := func(id string) bool {
		return id != "" && parts.Newest(roots, func(s parts.Session) bool { return s.ID == id }) != ""
	}
	switch {
	case listed(mine):
		return mine
	case listed(kept):
		return kept
	case listed(shown) && !taken(shown):
		return shown
	}
	return newestFree(roots, taken)
}

// newestFree is the newest of roots no other OpenCode works in, or "".
func newestFree(roots []parts.Session, taken func(string) bool) string {
	return parts.Newest(roots, func(s parts.Session) bool { return !taken(s.ID) })
}

// workedIn is the conversations known to be the session's own, for a meter,
// by when its part of each begins: every one its OpenCode was heard in,
// however soon `/new` left it, less those another OpenCode took over. The
// newest one free is taken only where the folder is a worktree of the
// session's own and none is known, for a first turn that was over before
// anyone listened. In a folder of the person's the newest may be another
// OpenCode's: a chat can show it and move on, but what is counted stays
// counted.
func (o *owners) workedIn(ctx context.Context, api api, session domain.Session) map[string]int64 {
	server := *session.Launch.Server
	o.current(ctx, server)
	own, known := o.part(server)
	if known || session.Folder != "" {
		return own
	}
	roots, err := parts.Roots(ctx, api, server.Since, parts.Directory(server.Directory))
	if err != nil {
		return own
	}
	if id := newestFree(roots, func(id string) bool { return o.others(server.Password, id) }); id != "" {
		own[id] = 0
	}
	return own
}

// part is what server's process worked in and still has, the conversation
// the session kept included, and whether it is known to have worked in any,
// one it lost included.
func (o *owners) part(server domain.AgentServer) (own map[string]int64, known bool) {
	o.mu.Lock()
	defer o.mu.Unlock()
	own = map[string]int64{}
	if server.Conversation != "" {
		own[server.Conversation] = 0
	}
	if watch, ok := o.watches[server.Password]; ok {
		maps.Copy(own, watch.worked)
		known = len(watch.lost) > 0
		for id := range watch.lost {
			delete(own, id)
		}
	}
	return own, known || len(own) > 0
}
