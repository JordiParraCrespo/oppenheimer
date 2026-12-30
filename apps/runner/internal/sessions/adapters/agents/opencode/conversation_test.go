package opencode_test

import (
	"context"
	"encoding/json"
	"fmt"
	"image"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

const password = "the-session-password"

// server is OpenCode's local API as its TUI serves it: the conversations
// in the folder and their messages, newest last, behind the session's
// password. It answers `limit` with the newest messages, as OpenCode does.
type server struct {
	mu       sync.Mutex
	password string
	sessions []map[string]any
	messages map[string][]map[string]any
	reads    int
	// refuses is the read of messages that fails, 0 for none.
	refuses int
	// asked is the directory the last session list was asked for.
	asked string
	// listed is how many times the conversations were listed: one per check.
	listed int
	server *httptest.Server
	// events is what this OpenCode process says on its event stream, to
	// every listener, and listening how many listen.
	events    []chan string
	listening int
	done      chan struct{}
	// busy are the conversations it says it runs a turn in.
	busy map[string]bool
}

func newServer(t *testing.T) *server {
	t.Helper()
	oc := &server{password: password, messages: map[string][]map[string]any{}, done: make(chan struct{})}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /session", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("roots") != "true" {
			http.Error(w, "roots only", http.StatusBadRequest)
			return
		}
		oc.mu.Lock()
		defer oc.mu.Unlock()
		oc.asked = r.URL.Query().Get("directory")
		oc.listed++
		_ = json.NewEncoder(w).Encode(oc.sessions)
	})
	mux.HandleFunc("GET /session/status", func(w http.ResponseWriter, _ *http.Request) {
		oc.mu.Lock()
		defer oc.mu.Unlock()
		statuses := map[string]any{}
		for id := range oc.busy {
			statuses[id] = map[string]any{"type": "busy"}
		}
		_ = json.NewEncoder(w).Encode(statuses)
	})
	mux.HandleFunc("GET /session/{id}/message", func(w http.ResponseWriter, r *http.Request) {
		oc.mu.Lock()
		defer oc.mu.Unlock()
		oc.reads++
		if oc.reads == oc.refuses {
			http.Error(w, "busy", http.StatusServiceUnavailable)
			return
		}
		// A conversation OpenCode deleted: it answers for it no more.
		if strings.HasPrefix(r.PathValue("id"), "ses_gone") {
			http.NotFound(w, r)
			return
		}
		list := oc.messages[r.PathValue("id")]
		// The cursor is opaque to the reader; here, how many come before.
		if before, err := strconv.Atoi(r.URL.Query().Get("before")); err == nil {
			list = list[:before]
		}
		if limit, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && limit < len(list) {
			w.Header().Set("X-Next-Cursor", strconv.Itoa(len(list)-limit))
			list = list[len(list)-limit:]
		}
		_ = json.NewEncoder(w).Encode(list)
	})
	mux.HandleFunc("GET /session/{id}", func(w http.ResponseWriter, r *http.Request) {
		oc.mu.Lock()
		defer oc.mu.Unlock()
		for _, session := range oc.sessions {
			if session["id"] == r.PathValue("id") {
				_ = json.NewEncoder(w).Encode(session)
				return
			}
		}
		http.NotFound(w, r)
	})
	mux.HandleFunc("GET /session/{id}/children", func(w http.ResponseWriter, r *http.Request) {
		oc.mu.Lock()
		defer oc.mu.Unlock()
		children := []map[string]any{}
		for _, session := range oc.sessions {
			if session["parentID"] == r.PathValue("id") {
				children = append(children, session)
			}
		}
		_ = json.NewEncoder(w).Encode(children)
	})
	mux.HandleFunc("GET /event", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = fmt.Fprint(w, "data: {\"id\":\"1\",\"type\":\"server.connected\",\"properties\":{}}\n\n")
		w.(http.Flusher).Flush()
		events := make(chan string, 16)
		oc.mu.Lock()
		oc.events = append(oc.events, events)
		oc.listening++
		oc.mu.Unlock()
		defer func() {
			oc.mu.Lock()
			oc.listening--
			oc.mu.Unlock()
		}()
		for {
			select {
			case <-r.Context().Done():
				return
			case <-oc.done:
				return
			case data := <-events:
				_, _ = fmt.Fprintf(w, "data: %s\n\n", data)
				w.(http.Flusher).Flush()
			}
		}
	})
	oc.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, given, ok := r.BasicAuth()
		if !ok || user != domain.AgentServerUser || given != oc.password {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		mux.ServeHTTP(w, r)
	}))
	t.Cleanup(oc.server.Close)
	// Before the server closes: a stream the runner keeps open would hold
	// it.
	t.Cleanup(func() { close(oc.done) })
	return oc
}

func (oc *server) port(t *testing.T) int {
	t.Helper()
	_, port, err := net.SplitHostPort(oc.server.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	n, _ := strconv.Atoi(port)
	return n
}

func (oc *server) conversation(id string, updated int64) {
	oc.conversationIn(id, "", updated)
}

func (oc *server) conversationIn(id, directory string, updated int64) {
	oc.mu.Lock()
	defer oc.mu.Unlock()
	session := map[string]any{"id": id, "time": map[string]any{"created": updated, "updated": updated}}
	if directory != "" {
		session["directory"] = directory
	}
	oc.sessions = append(oc.sessions, session)
}

// say appends a message, or replaces the one with its id, as OpenCode
// updates a message in place while it is written.
func (oc *server) say(conversation string, message map[string]any) {
	oc.mu.Lock()
	defer oc.mu.Unlock()
	id := message["info"].(map[string]any)["id"]
	list := oc.messages[conversation]
	for i, existing := range list {
		if existing["info"].(map[string]any)["id"] == id {
			list[i] = message
			return
		}
	}
	oc.messages[conversation] = append(list, message)
}

func userMessage(id, text string) map[string]any {
	return map[string]any{
		"info":  map[string]any{"id": id, "role": "user", "time": map[string]any{"created": 1_700_000_000_000}},
		"parts": []any{map[string]any{"id": id + "-p", "type": "text", "text": text}},
	}
}

func assistantMessage(id string, completed bool, parts ...map[string]any) map[string]any {
	when := map[string]any{"created": 1_700_000_001_000}
	if completed {
		when["completed"] = 1_700_000_009_000
	}
	list := make([]any, len(parts))
	for i, part := range parts {
		list[i] = part
	}
	return map[string]any{
		"info": map[string]any{
			"id": id, "role": "assistant", "time": when, "modelID": "claude-opus-5-5",
			"tokens": map[string]any{"input": 1200, "output": 80, "cache": map[string]any{"read": 300, "write": 0}},
		},
		"parts": list,
	}
}

func bashCall(status string) map[string]any {
	state := map[string]any{
		"status": status,
		"input":  map[string]any{"command": "pnpm test", "description": "Run the tests"},
		"time":   map[string]any{"start": 1_700_000_002_000},
	}
	if status == "completed" {
		state["output"] = "12 passed"
		state["time"] = map[string]any{"start": 1_700_000_002_000, "end": 1_700_000_003_000}
	}
	return map[string]any{"id": "prt-bash", "type": "tool", "callID": "call-1", "tool": "bash", "state": state}
}

// speaksOf has the OpenCode process say on its event stream that
// conversation changed, as it does while its TUI works in it.
func (oc *server) speaksOf(conversation string) {
	oc.mu.Lock()
	defer oc.mu.Unlock()
	for _, events := range oc.events {
		select {
		case events <- fmt.Sprintf(`{"type":"session.status","properties":{"sessionID":%q,"status":{"type":"busy"}}}`, conversation):
		default:
		}
	}
}

// speaksOfTo says it on the nth event stream alone (0 the first opened), as
// when the others dropped.
func (oc *server) speaksOfTo(n int, conversation string) {
	oc.mu.Lock()
	defer oc.mu.Unlock()
	oc.events[n] <- fmt.Sprintf(`{"type":"session.status","properties":{"sessionID":%q,"status":{"type":"busy"}}}`, conversation)
}

// listened waits until n event streams are open.
func (oc *server) listened(t *testing.T, n int) {
	t.Helper()
	chattest.Eventually(t, "the event stream", func() bool {
		oc.mu.Lock()
		defer oc.mu.Unlock()
		return oc.listening >= n
	})
}

func follow(t *testing.T, server domain.AgentServer, sink *chattest.Recorder) {
	t.Helper()
	attach(t, transcript.New(transcript.Options{}), server, sink)
}

// attach opens the chat on reader until the test ends.
func attach(t *testing.T, reader *transcript.Reader, server domain.AgentServer, sink *chattest.Recorder) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = reader.Follow(ctx, domain.Session{Agent: domain.AgentOpenCode, Launch: domain.Launch{Server: &server}}, 64<<10, 256, app.ChatAsks{}, sink.Emit)
	}()
	t.Cleanup(func() { cancel(); <-done })
}

// checked waits until the follower has checked the conversations twice
// more: what it has seen by now is in its answer.
func (oc *server) checked(t *testing.T) {
	t.Helper()
	oc.mu.Lock()
	from := oc.listed
	oc.mu.Unlock()
	chattest.Eventually(t, "two more checks", func() bool {
		oc.mu.Lock()
		defer oc.mu.Unlock()
		return oc.listed >= from+2
	})
}

// lastText is the text of the chat's last entry, or "".
func lastText(sink *chattest.Recorder) string {
	got := sink.Entries()
	if len(got) == 0 {
		return ""
	}
	text, _ := chattest.Block(got[len(got)-1])["text"].(string)
	return text
}

// An OpenCode conversation reaches the chat as the transcript lines it
// already draws: the prompt, then a call as it starts and its result as it
// ends, under the names the chat knows; a reply only once it is written.
// Regression: a call sent only once it ends (no live row), a reply sent
// half-written, or OpenCode's own tool names reaching a chat that does not
// know them.
func TestAnOpenCodeConversationReadsAsTheChatsTranscript(t *testing.T) {
	oc := newServer(t)
	oc.busy = map[string]bool{"ses_a": true}
	oc.conversation("ses_a", 1_700_000_000_000)
	oc.say("ses_a", userMessage("msg_1", "run the tests"))
	oc.say("ses_a", assistantMessage("msg_2", false,
		map[string]any{"id": "prt-think", "type": "reasoning", "text": "Tests first.", "time": map[string]any{"start": 1_700_000_001_000, "end": 1_700_000_001_500}},
		bashCall("running"),
		map[string]any{"id": "prt-reply", "type": "text", "text": "All", "time": map[string]any{"start": 1_700_000_004_000}},
	))
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password}, sink)

	chattest.Eventually(t, "the history", func() bool { return len(sink.Entries()) == 3 })
	got := sink.Entries()
	if block := chattest.Block(got[0]); got[0]["type"] != "user" || block["text"] != "run the tests" {
		t.Fatalf("first entry = %v, want the prompt", got[0])
	}
	if block := chattest.Block(got[1]); block["type"] != "thinking" || block["thinking"] != "Tests first." {
		t.Fatalf("second entry = %v, want the thought", got[1])
	}
	call := chattest.Block(got[2])
	input, _ := call["input"].(map[string]any)
	if call["type"] != "tool_use" || call["name"] != "Bash" || call["id"] != "call-1" || input["command"] != "pnpm test" {
		t.Fatalf("third entry = %v, want the running call as Bash", got[2])
	}
	if usage, _ := got[2]["message"].(map[string]any)["usage"].(map[string]any); usage["input_tokens"] != float64(1200) || usage["cache_read_input_tokens"] != float64(300) {
		t.Fatalf("usage = %v, want OpenCode's tokens in the chat's names", usage)
	}

	oc.say("ses_a", assistantMessage("msg_2", true,
		map[string]any{"id": "prt-think", "type": "reasoning", "text": "Tests first.", "time": map[string]any{"start": 1_700_000_001_000, "end": 1_700_000_001_500}},
		bashCall("completed"),
		map[string]any{"id": "prt-reply", "type": "text", "text": "All 12 pass.", "time": map[string]any{"start": 1_700_000_004_000, "end": 1_700_000_005_000}},
	))
	chattest.Eventually(t, "the result and the reply", func() bool { return len(sink.Entries()) == 5 })
	got = sink.Entries()
	if result := chattest.Block(got[3]); got[3]["type"] != "user" || result["type"] != "tool_result" || result["tool_use_id"] != "call-1" || result["content"] != "12 passed" {
		t.Fatalf("fourth entry = %v, want the call's result", got[3])
	}
	if reply := chattest.Block(got[4]); reply["type"] != "text" || reply["text"] != "All 12 pass." {
		t.Fatalf("fifth entry = %v, want the whole reply", got[4])
	}
	for _, batch := range sink.Got[1:] {
		if batch.Reset {
			t.Fatalf("a later batch started the history over: %+v", sink.Got)
		}
	}
}

// OpenCode's edits name their file and text its own way; the chat reads
// Claude's names for the path and the line counts, and a stopped turn as
// the note it shows for one. Regression: an edit row with no file or no
// counts, or a stopped turn that spins as working forever.
func TestOpenCodeEditsAndStopsReadAsTheChatKnowsThem(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_a", 1_700_000_000_000)
	oc.say("ses_a", userMessage("msg_1", "rename it"))
	aborted := assistantMessage("msg_2", true, map[string]any{
		"id": "prt-edit", "type": "tool", "callID": "call-e", "tool": "edit",
		"state": map[string]any{
			"status": "completed", "output": "Edit applied.",
			"input": map[string]any{"filePath": "/w/a.ts", "oldString": "foo", "newString": "bar\nbaz"},
			"time":  map[string]any{"start": 1_700_000_002_000, "end": 1_700_000_003_000},
		},
	})
	aborted["info"].(map[string]any)["error"] = map[string]any{"name": "MessageAbortedError", "data": map[string]any{"message": "aborted"}}
	oc.say("ses_a", aborted)
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password}, sink)

	chattest.Eventually(t, "the edit and the stop", func() bool { return len(sink.Entries()) == 4 })
	got := sink.Entries()
	edit := chattest.Block(got[1])
	input, _ := edit["input"].(map[string]any)
	if edit["name"] != "Edit" || input["file_path"] != "/w/a.ts" || input["old_string"] != "foo" || input["new_string"] != "bar\nbaz" {
		t.Fatalf("edit = %v, want Claude's names for its fields", edit)
	}
	if stop := chattest.Block(got[3]); got[3]["type"] != "user" || stop["text"] != "[Request interrupted by user]" {
		t.Fatalf("last entry = %v, want the interrupted note", got[3])
	}
}

// OpenCode gives GPT models `apply_patch` in place of `edit`: one call that may
// change several files, each drawn as its own edit and settled by the one
// result; and a skill is named by what it loads. Regression: a row that said
// `apply_patch`, with no file and no counts.
func TestAnOpenCodePatchReadsAsAnEditPerFile(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_a", 1_700_000_000_000)
	oc.say("ses_a", userMessage("msg_1", "fix it"))
	call := func(id, tool string, input map[string]any) map[string]any {
		return map[string]any{
			"id": "prt-" + id, "type": "tool", "callID": id, "tool": tool,
			"state": map[string]any{
				"status": "completed", "output": "Done.", "input": input,
				"time": map[string]any{"start": 1_700_000_002_000, "end": 1_700_000_003_000},
			},
		}
	}
	oc.say("ses_a", assistantMessage("msg_2", true,
		call("call-s", "skill", map[string]any{"name": "deslop"}),
		call("call-p", "apply_patch", map[string]any{"patchText": "*** Begin Patch\n*** Update File: a.ts\n@@\n-foo\n+bar\n*** Add File: b.ts\n+baz\n*** End Patch"}),
		call("call-x", "apply_patch", map[string]any{"patchText": "not a patch"}),
	))
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password}, sink)

	chattest.Eventually(t, "the calls and their results", func() bool { return len(sink.Entries()) >= 9 })
	var got []string
	for _, entry := range sink.Entries()[1:] {
		message, _ := entry["message"].(map[string]any)
		blocks, _ := message["content"].([]any)
		for _, raw := range blocks {
			block, _ := raw.(map[string]any)
			input, _ := block["input"].(map[string]any)
			line := fmt.Sprint(block["type"], " ", block["id"], block["tool_use_id"], " ", block["name"])
			for _, key := range []string{"skill", "file_path", "old_string", "new_string", "content"} {
				if value, ok := input[key]; ok {
					line += fmt.Sprintf(" %s=%v", key, value)
				}
			}
			got = append(got, strings.ReplaceAll(line, "<nil>", ""))
		}
	}
	want := []string{
		"tool_use call-s Skill skill=deslop",
		"tool_result call-s ",
		"tool_use call-p Edit file_path=a.ts old_string=foo new_string=bar",
		"tool_use call-p#2 Write file_path=b.ts content=baz",
		"tool_result call-p ",
		"tool_result call-p#2 ",
		"tool_use call-x apply_patch",
		"tool_result call-x ",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("got:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// A permission refused ends the turn, though OpenCode leaves the reply as one
// that goes on (1.19.6): only its status says it is idle. Regression: the chat
// drew the turn as still working, and queued every message sent after it. A
// turn that waits on the person, or goes on, is not ended.
func TestAnOpenCodeTurnRefusedAPermissionEnds(t *testing.T) {
	refused := bashCall("error")
	refused["state"].(map[string]any)["error"] = "The user rejected permission to use this specific tool call."
	reply := assistantMessage("msg_2", true, refused)
	reply["info"].(map[string]any)["finish"] = "tool-calls"
	oc := newServer(t)
	oc.busy = map[string]bool{"ses_1": true}
	oc.conversation("ses_1", 10)
	oc.say("ses_1", userMessage("msg_1", "Run the tests"))
	oc.say("ses_1", reply)
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password}, sink)

	oc.checked(t)
	if got := sink.Entries(); len(got) != 3 {
		t.Fatalf("entries = %v, want the prompt, the call and its refusal while the turn is busy", got)
	}
	oc.mu.Lock()
	oc.busy = nil
	oc.mu.Unlock()
	chattest.Eventually(t, "the turn's end", func() bool { return len(sink.Entries()) == 4 })
	oc.checked(t)
	got := sink.Entries()
	last, _ := got[len(got)-1]["message"].(map[string]any)
	if len(got) != 4 || last["content"] != "[Request interrupted by user]" {
		t.Fatalf("entries = %v, want the turn ended once", got)
	}
}

// OpenCode is idle a moment before it writes the error a reply failed with
// (1.19.6, about 100 ms). Regression: "You stopped this turn" over an error
// nobody caused.
func TestAnOpenCodeReplyThatFailsIsNotOneThePersonStopped(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_1", 10)
	reply := assistantMessage("msg_2", false)
	oc.say("ses_1", userMessage("msg_1", "Look at this"))
	oc.say("ses_1", reply)
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password}, sink)
	chattest.Eventually(t, "the message", func() bool { return len(sink.Entries()) >= 1 })
	failed := assistantMessage("msg_2", true)
	failed["info"].(map[string]any)["error"] = map[string]any{"name": "APIError", "data": map[string]any{"message": "No images"}}
	oc.say("ses_1", failed)
	chattest.Eventually(t, "the error", func() bool { return len(sink.Entries()) >= 2 })
	got := sink.Entries()
	if said := chattest.Block(got[1]); len(got) != 2 || said["text"] != "**APIError**: No images" {
		t.Fatalf("entries = %v, want the message and the error alone", got)
	}
}

// A turn stopped while OpenCode waits to try a request again leaves a reply
// finished with nothing in it (1.19.6). Regression: the chat drew it as at
// work for ever, and held every message sent after it.
func TestAnOpenCodeTurnStoppedBetweenTriesEnds(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_1", 10)
	oc.say("ses_1", userMessage("msg_1", "Look at this"))
	oc.say("ses_1", assistantMessage("msg_2", true))
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password}, sink)
	chattest.Eventually(t, "the turn's end", func() bool { return len(sink.Entries()) >= 2 })
	last, _ := sink.Entries()[1]["message"].(map[string]any)
	if last["content"] != "[Request interrupted by user]" {
		t.Fatalf("last = %v, want the turn ended", last)
	}
}

// The summary OpenCode writes for the model is no reply, and a turn stopped
// between tries still ends once another follows it.
func TestAnOpenCodeConversationCompactedAndStoppedEarlierOn(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_1", 10)
	oc.say("ses_1", userMessage("msg_1", "Look at this"))
	oc.say("ses_1", assistantMessage("msg_2", true))
	compact := userMessage("msg_3", "")
	compact["parts"] = []any{map[string]any{"id": "prt-compact", "type": "compaction"}}
	oc.say("ses_1", compact)
	summary := assistantMessage("msg_4", true, map[string]any{"id": "prt-summary", "type": "text", "text": "Goal: look"})
	info := summary["info"].(map[string]any)
	info["mode"], info["finish"] = "compaction", "stop"
	oc.say("ses_1", summary)
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password}, sink)
	oc.checked(t)
	got := sink.Entries()
	if len(got) != 3 || chattest.Block(got[1])["text"] != "[Request interrupted by user]" || got[2]["isCompactSummary"] != true {
		t.Fatalf("entries = %v, want the message, its stop and the compaction", got)
	}
}

// A message sent while a turn waits on a permission is left with no reply when
// the permission is refused (1.19.6). Regression: the chat drew it as at work
// for ever. One just sent, whose turn has not begun, is not ended.
func TestAnOpenCodeMessageNoTurnAnswersEnds(t *testing.T) {
	oc := newServer(t)
	oc.busy = map[string]bool{"ses_1": true}
	oc.conversation("ses_1", 10)
	oc.say("ses_1", userMessage("msg_1", "Run the tests"))
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password}, sink)
	oc.checked(t)
	if got := sink.Entries(); len(got) != 1 {
		t.Fatalf("entries = %v, want the message alone while its turn runs", got)
	}
	oc.mu.Lock()
	oc.busy = nil
	oc.mu.Unlock()
	chattest.Eventually(t, "the turn's end", func() bool { return len(sink.Entries()) == 2 })
	last, _ := sink.Entries()[1]["message"].(map[string]any)
	if last["content"] != "[Request interrupted by user]" {
		t.Fatalf("last = %v, want the turn ended", last)
	}
}

// The session's conversation is the newest one touched since it launched,
// and `/new` in the TUI moves the chat to the new one from its top. An older
// conversation in the same folder is never shown as this session's.
// Regression: a session opened in a folder with history showing someone
// else's conversation, or `/new` appending to the old one.
func TestTheChatFollowsTheSessionsNewestOpenCodeConversation(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_old", 1_600_000_000_000)
	oc.say("ses_old", userMessage("msg_0", "an older conversation"))
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password, Since: 1_700_000_000_000}, sink)

	chattest.Eventually(t, "the empty history", func() bool {
		sink.Mu.Lock()
		defer sink.Mu.Unlock()
		return len(sink.Got) > 0
	})
	if got := sink.Entries(); len(got) != 0 {
		t.Fatalf("entries = %v, want none from a conversation older than the session", got)
	}

	oc.conversation("ses_new", 1_700_000_100_000)
	oc.say("ses_new", userMessage("msg_9", "a fresh start"))
	chattest.Eventually(t, "the new conversation", func() bool {
		got := sink.Entries()
		return len(got) == 1 && chattest.Block(got[0])["text"] == "a fresh start"
	})
}

// The API is the session's alone: a follower without its password reads
// nothing. Regression: an OpenCode launched without its password, which any
// account on the host could drive.
func TestOpenCodesAPIIsReadWithTheSessionsPassword(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_a", 1_700_000_000_000)
	oc.say("ses_a", userMessage("msg_1", "secret work"))
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: "wrong"}, sink)
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password}, &chattest.Recorder{})

	chattest.Eventually(t, "the right password's read", func() bool {
		oc.mu.Lock()
		defer oc.mu.Unlock()
		return oc.reads > 0
	})
	if got := sink.Entries(); len(got) != 0 {
		t.Fatalf("entries = %v, want none without the password", got)
	}
}

// A conversation longer than one check's window arrives whole, and what is
// said after it arrives once, without the history starting over.
// Regression: a reconnect that shows only the last few messages, or a
// window read that sends the history again.
func TestALongOpenCodeConversationArrivesWholeAndThenGrows(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_a", 1_700_000_000_000)
	for i := range 30 {
		oc.say("ses_a", userMessage(fmt.Sprintf("msg_%03d", i), fmt.Sprintf("prompt %d", i)))
	}
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password}, sink)
	chattest.Eventually(t, "the whole history", func() bool { return len(sink.Entries()) == 30 })

	oc.say("ses_a", userMessage("msg_100", "one more"))
	chattest.Eventually(t, "the new prompt", func() bool { return len(sink.Entries()) == 31 })
	got := sink.Entries()
	if chattest.Block(got[0])["text"] != "prompt 0" || chattest.Block(got[30])["text"] != "one more" {
		t.Fatalf("entries run from %v to %v, want the first prompt to the newest", got[0], got[30])
	}
}

// OpenCode keeps one store for a repository, so another session's worktree
// of the same repository lists its conversations beside this one's: the
// chat asks for its own directory's, and leaves out any other it is given.
// Regression: a pane that jumps to whichever worktree's agent wrote last.
func TestTheChatFollowsOnlyTheConversationsInTheSessionsDirectory(t *testing.T) {
	oc := newServer(t)
	mine, theirs := t.TempDir(), t.TempDir()
	oc.conversationIn("ses_mine", mine, 1_700_000_000_000)
	oc.say("ses_mine", userMessage("msg_1", "in my worktree"))
	oc.conversationIn("ses_theirs", theirs, 1_700_000_500_000)
	oc.say("ses_theirs", userMessage("msg_2", "in another worktree"))
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password, Directory: mine}, sink)

	chattest.Eventually(t, "this session's conversation", func() bool {
		got := sink.Entries()
		return len(got) == 1 && chattest.Block(got[0])["text"] == "in my worktree"
	})
	oc.mu.Lock()
	asked := oc.asked
	oc.mu.Unlock()
	if asked != mine {
		t.Fatalf("listed the conversations of %q, want the session's directory %q", asked, mine)
	}
}

// Two OpenCodes in one folder (two sessions started in the same directory,
// or one run by hand beside a session's) write to one store, and the other's
// conversation can be the newer. The runner listens to the session's own
// OpenCode while it runs, chat open or not, so the chat first opened while
// it sits idle shows its conversation, and so does one opened after the
// runner restarted, from what the session kept; `/new` in its TUI still
// moves it. Regression: a session's chat showing the conversation another
// OpenCode had last touched in the same folder, while its terminal showed
// its own.
func TestTheChatFollowsItsOwnOpenCodeNotAnotherInTheSameFolder(t *testing.T) {
	oc := newServer(t)
	oc.busy = map[string]bool{"ses_mine": true, "ses_theirs": true}
	oc.conversation("ses_mine", 1_700_000_100_000)
	oc.say("ses_mine", userMessage("msg_1", "connect to the raspberry pi"))
	reader := transcript.New(transcript.Options{})
	server := domain.AgentServer{Port: oc.port(t), Password: password, Since: 1_700_000_000_000}
	session := domain.Session{Agent: domain.AgentOpenCode, Launch: domain.Launch{Server: &server}}

	// The poll loop asks about the session while its OpenCode works, with
	// no chat open.
	if got := reader.ServedConversation(context.Background(), session); got != "" {
		t.Fatalf("served = %q before OpenCode said anything", got)
	}
	oc.listened(t, 1)
	oc.speaksOf("ses_mine")
	chattest.Eventually(t, "the conversation its OpenCode works in", func() bool { return reader.ServedConversation(context.Background(), session) == "ses_mine" })

	// Another OpenCode in the folder starts a conversation, newer than ours;
	// ours sits idle, and the chat is opened.
	oc.conversation("ses_theirs", 1_700_000_200_000)
	oc.say("ses_theirs", userMessage("msg_2", "someone else's question"))
	sink := &chattest.Recorder{}
	attach(t, reader, server, sink)
	oc.checked(t)
	if text := lastText(sink); text != "connect to the raspberry pi" {
		t.Fatalf("opened on %q, want the session's own conversation", text)
	}

	// `/new` in the session's TUI.
	oc.listened(t, 2)
	oc.conversation("ses_next", 1_700_000_300_000)
	oc.say("ses_next", userMessage("msg_3", "a fresh start"))
	oc.speaksOf("ses_next")
	chattest.Eventually(t, "the new conversation", func() bool { return lastText(sink) == "a fresh start" })

	// The runner restarted, and the session kept its conversation.
	kept := server
	kept.Conversation = "ses_mine"
	again := &chattest.Recorder{}
	attach(t, transcript.New(transcript.Options{}), kept, again)
	oc.checked(t)
	if text := lastText(again); text != "connect to the raspberry pi" {
		t.Fatalf("after a restart opened on %q, want the conversation the session kept", text)
	}
}

// What the runner's own listener hears supersedes what an open chat heard
// before: a chat whose stream dropped, while the runner's did not, still
// moves on `/new`, and never claims the old conversation back. Regression:
// the chat stuck on the conversation it once heard, saving it over the new
// one.
func TestTheRunnersListenerSupersedesWhatTheChatHeardBefore(t *testing.T) {
	oc := newServer(t)
	oc.busy = map[string]bool{"ses_mine": true, "ses_theirs": true}
	oc.conversation("ses_mine", 1_700_000_100_000)
	oc.say("ses_mine", userMessage("msg_1", "the first conversation"))
	reader := transcript.New(transcript.Options{})
	server := domain.AgentServer{Port: oc.port(t), Password: password, Since: 1_700_000_000_000}
	session := domain.Session{Agent: domain.AgentOpenCode, Launch: domain.Launch{Server: &server}}

	reader.ServedConversation(context.Background(), session)
	oc.listened(t, 1)
	sink := &chattest.Recorder{}
	attach(t, reader, server, sink)
	oc.listened(t, 2)
	oc.speaksOf("ses_mine")
	chattest.Eventually(t, "the first conversation", func() bool { return lastText(sink) == "the first conversation" })

	// `/new`, heard by the runner's listener alone.
	oc.conversation("ses_next", 1_700_000_300_000)
	oc.say("ses_next", userMessage("msg_2", "a fresh start"))
	oc.speaksOfTo(0, "ses_next")
	chattest.Eventually(t, "the runner hearing it", func() bool { return reader.ServedConversation(context.Background(), session) == "ses_next" })
	chattest.Eventually(t, "the chat moving", func() bool { return lastText(sink) == "a fresh start" })
	oc.checked(t)
	if got := reader.ServedConversation(context.Background(), session); got != "ses_next" {
		t.Fatalf("served = %q after the chat checked again, want the new conversation kept", got)
	}
}

// A conversation OpenCode 1.19.6 wrote (testdata, as its API answered, its
// paths scrubbed), its model a stand-in: a command that failed, a read, an
// edit and a new file the person allowed, two searches, a plan, a subagent, a
// question, a command stopped and one refused. The chat it reads as is saved
// beside it. Regression: a change to the reader, or a new version of
// OpenCode, that loses one of them.
func TestASavedOpenCodeConversationReadsAsItsSavedChat(t *testing.T) {
	saved, err := os.ReadFile(filepath.Join("testdata", "conversation.json"))
	if err != nil {
		t.Fatal(err)
	}
	var kept struct {
		Sessions []map[string]any            `json:"sessions"`
		Messages map[string][]map[string]any `json:"messages"`
	}
	if err := json.Unmarshal(saved, &kept); err != nil {
		t.Fatal(err)
	}
	oc := newServer(t)
	oc.sessions, oc.messages = kept.Sessions, kept.Messages
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password, Directory: "/home/dev/src/app"}, sink)
	oc.checked(t)
	chattest.Saved(t, filepath.Join("testdata", "chat.jsonl"), sink.Entries())
}

// An image sent to OpenCode, which its API answers as a data URL, reaches the
// chat as a picture; one at another address is never fetched. Regression: "1
// file attached" in place of the image.
func TestAnImageSentToOpenCodeReachesTheChatAsAPreview(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_1", 1)
	message := userMessage("msg_1", "Match this")
	parts, _ := message["parts"].([]any)
	message["parts"] = append(parts,
		map[string]any{"id": "prt_a", "type": "file", "mime": "image/png", "url": "data:image/png;base64," + chattest.Picture(t, 40, 10)},
		map[string]any{"id": "prt_b", "type": "file", "mime": "image/png", "url": "https://example.com/a.png"})
	oc.say("ses_1", message)
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password}, sink)

	chattest.Eventually(t, "the message", func() bool { return len(sink.Entries()) == 1 })
	if previews := chattest.Previews(t, sink.Entries()[0]); !slices.Equal(previews, []image.Point{{X: 40, Y: 10}, {}}) {
		t.Fatalf("previews = %v, want the pasted image's and none for the other", previews)
	}
}

// A chat of OpenCode's goes tail first, and what is said after it opened
// still arrives. What breaks this: a page counted from the subagents' lines
// too, or the turns kept back sent again by a later check.
func TestAnOpenCodeChatGoesTailFirst(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_long", 10)
	for i := range 100 {
		id := fmt.Sprintf("msg_%03d", i)
		oc.say("ses_long", userMessage(id+"a", "Question "+id))
		call := bashCall("completed")
		call["id"], call["callID"] = id+"-bash", id+"-call"
		if i%10 == 0 {
			child := "ses_child" + id
			oc.say(child, userMessage(child+"-m", "Look around"))
			call["tool"] = "task"
			call["state"].(map[string]any)["metadata"] = map[string]any{"sessionId": child}
		}
		oc.say("ses_long", assistantMessage(id+"b", true, call,
			map[string]any{"id": id + "-text", "type": "text", "text": "Answer " + id}))
	}
	server := domain.AgentServer{Port: oc.port(t), Password: password}
	chattest.TailFirst(t, transcript.New(transcript.Options{}),
		domain.Session{Agent: domain.AgentOpenCode, Launch: domain.Launch{Server: &server}})
}
