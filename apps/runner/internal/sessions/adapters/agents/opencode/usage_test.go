package opencode_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// at is when the test's conversations begin, in OpenCode's milliseconds, and
// hour the bucket it falls in.
const (
	at   = int64(1_700_000_000_000)
	hour = at / 1000 / 3600 * 3600
)

// replied is an assistant message as OpenCode 1.19.6 serves one: a step, its
// calls, and tokens whose output leaves out the 40 it reasoned with.
func replied(id string, created int64, completed bool, calls ...map[string]any) map[string]any {
	when := map[string]any{"created": created}
	tokens := map[string]any{"input": 0, "output": 0, "reasoning": 0, "cache": map[string]any{"read": 0, "write": 0}}
	if completed {
		when["completed"] = created + 900
		tokens = map[string]any{"input": 700, "output": 60, "reasoning": 40, "cache": map[string]any{"read": 300, "write": 5}}
	}
	parts := []map[string]any{{"id": id + "-step", "type": "step-start"}}
	for i, call := range calls {
		call["id"], call["type"] = fmt.Sprintf("%s-call-%d", id, i), "tool"
		parts = append(parts, call)
	}
	return map[string]any{
		"info":  map[string]any{"id": id, "role": "assistant", "time": when, "modelID": "claude-opus-5-6", "providerID": "anthropic", "tokens": tokens},
		"parts": parts,
	}
}

func called(tool, status string, metadata map[string]any) map[string]any {
	return map[string]any{"callID": "c", "tool": tool, "state": map[string]any{"status": status, "metadata": metadata}}
}

// using is a live session whose OpenCode was last heard in ses_main.
func using(t *testing.T, oc *server) domain.Session {
	return domain.Session{
		ID: "s1", Agent: domain.AgentOpenCode, State: domain.StateIdle,
		Launch: domain.Launch{Server: &domain.AgentServer{Port: oc.port(t), Password: password, Conversation: "ses_main", Since: at - 1000}},
	}
}

func tokensOf(source string, messages int64) domain.UsageTokens {
	return domain.UsageTokens{
		Source: source, Hour: hour, Model: "claude-opus-5-6", Messages: messages,
		InputTokens: 700 * messages, OutputTokens: 100 * messages, CacheReadTokens: 300 * messages, CacheWriteTokens: 5 * messages,
	}
}

func wantTokens(t *testing.T, got domain.UsageTotals, want ...domain.UsageTokens) {
	t.Helper()
	if fmt.Sprint(got.Tokens) != fmt.Sprint(want) {
		t.Fatalf("tokens = %+v, want %+v", got.Tokens, want)
	}
}

// A reply counts once however often it is read, reasoning as output; a call
// counts once and fails on an error or a bad exit code; a command the person
// ran themselves (`!ls`) is no call of the agent's. Regression: OpenCode
// sessions showing no tokens at all, reasoning left out of the cost, or a
// reply counted again at each pass.
func TestAnOpenCodeSessionsRepliesAndCallsAreCountedOnce(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_main", at)
	oc.say("ses_main", userMessage("msg_1", "run the tests"))
	oc.say("ses_main", replied("msg_2", at+1000, false, called("bash", "running", nil)))
	oc.say("ses_main", map[string]any{
		"info":  map[string]any{"id": "msg_0", "role": "assistant", "modelID": "claude-opus-5-6", "time": map[string]any{"created": at, "completed": at + 1}},
		"parts": []any{map[string]any{"id": "own", "type": "tool", "tool": "bash", "state": map[string]any{"status": "completed"}}},
	})
	reader, session := transcript.New(transcript.Options{}), using(t, oc)

	wantTokens(t, reader.Usage(session))
	oc.say("ses_main", replied("msg_2", at+1000, true,
		called("bash", "completed", map[string]any{"exit": 3}), called("read", "error", nil), called("bash", "completed", map[string]any{"exit": 0})))
	reader.Usage(session)
	got := reader.Usage(session)

	wantTokens(t, got, tokensOf("ses_main", 1))
	calls := map[string][2]int64{}
	for _, tool := range got.Tools {
		calls[tool.Tool] = [2]int64{tool.Calls, *tool.Errors}
	}
	if len(calls) != 2 || calls["Bash"] != [2]int64{2, 1} || calls["Read"] != [2]int64{1, 1} {
		t.Fatalf("calls and failures = %v", calls)
	}
}

// A fork opens with copies of the messages before it, under ids of their
// own, and a conversation reopened from before the session holds another's
// work. Regression: either counted a second time.
func TestAnOpenCodeForkCountsOnlyItsOwnReplies(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_main", at+10_000)
	oc.say("ses_main", replied("msg_copy", at+1000, true, called("bash", "completed", nil)))
	oc.say("ses_main", replied("msg_own", at+11_000, true))
	session := using(t, oc)
	got := transcript.New(transcript.Options{}).Usage(session)
	wantTokens(t, got, tokensOf("ses_main", 1))
	if len(got.Tools) != 0 {
		t.Fatalf("tools = %+v, want none of the copied calls", got.Tools)
	}

	session.Launch.Server.Since = at + 20_000
	wantTokens(t, transcript.New(transcript.Options{}).Usage(session))
}

// A subagent works in a conversation of its own, counted beside the one that
// started it, also while that one waits. Regression: a subagent's tokens
// missing from its session.
func TestAnOpenCodeSubagentsTokensCountInItsSession(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_main", at)
	oc.say("ses_main", replied("msg_1", at+1000, true))
	reader, session := transcript.New(transcript.Options{}), using(t, oc)
	reader.Usage(session)

	oc.mu.Lock()
	oc.sessions = append(oc.sessions, map[string]any{"id": "ses_child", "parentID": "ses_main", "time": map[string]any{"created": at, "updated": at}})
	oc.mu.Unlock()
	oc.say("ses_child", replied("msg_c", at+2000, true))
	wantTokens(t, reader.Usage(session), tokensOf("ses_child", 1), tokensOf("ses_main", 1))
}

// A long conversation is read back to its start once, then only its end, and
// not at all while OpenCode has not touched it. Regression: everything
// before the last page never counted, or the whole history read each minute.
func TestALongOpenCodeConversationIsReadWholeOnce(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_main", at)
	for i := range 120 {
		oc.say("ses_main", replied(fmt.Sprintf("msg_%03d", i), at+int64(i), true))
	}
	reader, session := transcript.New(transcript.Options{}), using(t, oc)
	wantTokens(t, reader.Usage(session), tokensOf("ses_main", 120))
	pages := func() int {
		oc.mu.Lock()
		defer oc.mu.Unlock()
		return oc.reads
	}
	if got := pages(); got != 3 {
		t.Fatalf("read %d pages, want the 3 it has", got)
	}
	reader.Usage(session)
	if got := pages(); got != 3 {
		t.Fatalf("read %d pages with nothing new", got-3)
	}

	oc.say("ses_main", replied("msg_new", at+500, true))
	oc.mu.Lock()
	oc.sessions[0]["time"].(map[string]any)["updated"] = at + 500
	oc.mu.Unlock()
	wantTokens(t, reader.Usage(session), tokensOf("ses_main", 121))
	if got := pages(); got != 4 {
		t.Fatalf("read %d pages for one new reply, want 1", got-3)
	}
}

// What was counted stays once OpenCode is gone, and after `/new` the
// conversation left behind counts beside the new one; another OpenCode's in
// the same folder never does. Regression: a stopped session's totals lost,
// or someone else's work counted as this session's.
func TestOnlyTheConversationsTheSessionsOpenCodeWorkedInAreCounted(t *testing.T) {
	oc := newServer(t)
	for i, id := range []string{"ses_main", "ses_new", "ses_other"} {
		oc.conversation(id, at+int64(i))
		oc.say(id, replied("msg_"+id, at+1000, true))
	}
	reader, session := transcript.New(transcript.Options{}), using(t, oc)
	reader.ServedConversation(t.Context(), session)
	oc.listened(t, 1)
	oc.speaksOf("ses_new")
	want := []domain.UsageTokens{tokensOf("ses_main", 1), tokensOf("ses_new", 1)}
	chattest.Eventually(t, "both conversations", func() bool { return len(reader.Usage(session).Tokens) == 2 })
	wantTokens(t, reader.Usage(session), want...)

	session.State = domain.StateClosed
	wantTokens(t, reader.Usage(session), want...)
}

// A conversation the person left with `/new` moments after opening it counts
// like the others. Regression: two `/new` between two passes, and the work
// in the middle one in no total.
func TestAConversationLeftBetweenTwoPassesIsCounted(t *testing.T) {
	oc := newServer(t)
	ids := []string{"ses_brief", "ses_last", "ses_main"}
	for i, id := range ids {
		oc.conversation(id, at+int64(i))
		oc.say(id, replied("msg_"+id, at+1000, true))
	}
	reader, session := transcript.New(transcript.Options{}), using(t, oc)
	reader.ServedConversation(t.Context(), session)
	oc.listened(t, 1)
	oc.speaksOf("ses_brief")
	oc.speaksOf("ses_last")
	chattest.Eventually(t, "all three", func() bool { return len(reader.Usage(session).Tokens) == 3 })
}

// A conversation another session's OpenCode opened is that session's from
// then on, and what came before stays the first one's. Regression: its later
// replies counted in both.
func TestAConversationTakenOverCountsOnceInEachSession(t *testing.T) {
	first, second := newServer(t), newServer(t)
	now := time.Now().UnixMilli()
	for _, oc := range []*server{first, second} {
		oc.conversation("ses_main", at)
		oc.say("ses_main", replied("msg_1", at+1000, true))
	}
	reader, one, two := transcript.New(transcript.Options{}), using(t, first), using(t, second)
	two.ID, two.Launch.Server.Password, two.Launch.Server.Conversation = "s2", "another", ""
	second.password = "another"
	two.Folder = "/home/jordi/shop"
	reader.ServedConversation(t.Context(), one)
	reader.ServedConversation(t.Context(), two)
	wantTokens(t, reader.Usage(one), tokensOf("ses_main", 1))

	second.listened(t, 1)
	second.speaksOf("ses_main")
	chattest.Eventually(t, "the second session having it", func() bool { return reader.ServedConversation(t.Context(), two) == "ses_main" })
	for _, oc := range []*server{first, second} {
		oc.say("ses_main", replied("msg_2", now+60_000, true))
		oc.mu.Lock()
		oc.sessions[0]["time"].(map[string]any)["updated"] = now + 60_000
		oc.mu.Unlock()
	}
	wantTokens(t, reader.Usage(one), tokensOf("ses_main", 1))
	got := reader.Usage(two)
	if len(got.Tokens) != 1 || got.Tokens[0].Messages != 1 || got.Tokens[0].Hour == hour {
		t.Fatalf("second session's tokens = %+v, want only the reply made in it", got.Tokens)
	}

	// Launched again on the conversation it kept, the first still has only its part.
	one.Launch.Server.Password, first.password = "relaunched", "relaunched"
	reader.ServedConversation(t.Context(), one)
	wantTokens(t, reader.Usage(one), tokensOf("ses_main", 1))
}

// What a session worked in before it was launched again is still read to its
// start. Regression: a long conversation left with `/new` and cut short by a
// restart kept the count it had.
func TestAConversationLeftBeforeARestartIsStillReadWhole(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_main", at)
	oc.conversation("ses_next", at+1)
	for i := range 220 {
		oc.say("ses_main", replied(fmt.Sprintf("msg_%03d", i), at+int64(i), true))
	}
	reader, session := transcript.New(transcript.Options{}), using(t, oc)
	oc.refuses = 3
	wantTokens(t, reader.Usage(session), tokensOf("ses_main", 100))

	session.Launch.Server.Password, oc.password = "relaunched", "relaunched"
	session.Launch.Server.Conversation = "ses_next"
	wantTokens(t, reader.Usage(session), tokensOf("ses_main", 220))
}

// A conversation another session's OpenCode left is still that session's.
// Regression: a session not heard yet taking it for its own first turn.
func TestAConversationAnotherSessionLeftIsNotGuessed(t *testing.T) {
	oc := newServer(t)
	for i, id := range []string{"ses_left", "ses_main"} {
		oc.conversation(id, at+int64(i))
		oc.say(id, replied("msg_"+id, at+1000, true))
	}
	reader, busy := transcript.New(transcript.Options{}), using(t, oc)
	reader.ServedConversation(t.Context(), busy)
	oc.listened(t, 1)
	oc.speaksOf("ses_left")
	chattest.Eventually(t, "both of the busy session's", func() bool { return len(reader.Usage(busy).Tokens) == 2 })

	quiet := using(t, oc)
	quiet.ID, quiet.Launch.Server.Conversation = "s2", ""
	wantTokens(t, reader.Usage(quiet))

	// The runner restarted: what the busy session kept is still its own.
	oc.mu.Lock()
	oc.sessions = oc.sessions[1:]
	oc.mu.Unlock()
	restarted := transcript.New(transcript.Options{})
	restarted.ServedConversation(t.Context(), busy)
	wantTokens(t, restarted.Usage(quiet))
}

// A first turn that ends before the runner listens is found in the session's
// own worktree, and never guessed in a folder of the person's, where another
// OpenCode may have written it. Regression: a session with one quick turn
// showing no tokens, or another's counted as its own.
func TestAnOpenCodeTurnNobodyHeardIsFoundInTheSessionsOwnWorktree(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_quick", at)
	oc.say("ses_quick", replied("msg_1", at+1000, true))
	session := using(t, oc)
	session.Launch.Server.Conversation = ""
	wantTokens(t, transcript.New(transcript.Options{}).Usage(session), tokensOf("ses_quick", 1))

	session.Folder = "/home/jordi/shop"
	wantTokens(t, transcript.New(transcript.Options{}).Usage(session))
}

// A read cut short goes on, the next time, from where it stopped, and what
// arrived in between is counted too. Regression: a long conversation on a slow
// machine read from its end at every pass and never to its start, its
// subagents never at all.
func TestAnOpenCodeReadCutShortGoesOnWhereItStopped(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_main", at)
	for i := range 220 {
		oc.say("ses_main", replied(fmt.Sprintf("msg_%03d", i), at+int64(i), true))
	}
	reader, session := transcript.New(transcript.Options{}), using(t, oc)
	oc.refuses = 3
	wantTokens(t, reader.Usage(session), tokensOf("ses_main", 100))

	oc.say("ses_main", replied("msg_new", at+500, true))
	wantTokens(t, reader.Usage(session), tokensOf("ses_main", 221))
	oc.mu.Lock()
	defer oc.mu.Unlock()
	// Three, one of them refused, then the newest and the three left.
	if oc.reads != 7 {
		t.Fatalf("read %d pages, want 7", oc.reads)
	}
}

// A reply still being written is waited for however many messages follow it.
// Regression: one at the edge of a page left at the tokens it had so far.
func TestAnOpenCodeReplyIsCountedInFullPastAPagesEdge(t *testing.T) {
	oc := newServer(t)
	oc.conversation("ses_main", at)
	oc.say("ses_main", replied("msg_open", at+1, false))
	oc.say("ses_main", userMessage("msg_queued", "and then?"))
	reader, session := transcript.New(transcript.Options{}), using(t, oc)
	wantTokens(t, reader.Usage(session))

	oc.say("ses_main", replied("msg_open", at+1, true))
	for i := range 49 {
		oc.say("ses_main", replied(fmt.Sprintf("msg_%03d", i), at+10+int64(i), true))
	}
	wantTokens(t, reader.Usage(session), tokensOf("ses_main", 50))
}
