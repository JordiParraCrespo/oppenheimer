package claude_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

func firstPrompt(projects string) string {
	return readerOf(projects).FirstPrompt(domain.AgentClaude, conversation)
}

// A conversation Claude Code 2.1.358 wrote (testdata, answered by a stand-in
// for the model; its paths scrubbed, and of its lines only the ones a chat
// could show kept): a file read and a command that failed, a command and a
// new file approved, a question answered, a subagent, a command and a reply
// the person stopped. Regression: a version of Claude Code that writes any of
// these another way, read as an empty or a partial chat.
func TestASavedClaudeConversationReadsAsItsSavedChat(t *testing.T) {
	saved := func(name string) string {
		raw, err := os.ReadFile(filepath.Join("testdata", name))
		if err != nil {
			t.Fatal(err)
		}
		return strings.TrimSpace(string(raw))
	}
	projects := write(t, saved("conversation.jsonl"))
	subagents := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer", conversation, "subagents")
	if err := os.MkdirAll(subagents, 0o700); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(subagents, "agent-a49b9a20b48262631.jsonl"), saved("subagent.jsonl"))
	writeFile(t, filepath.Join(subagents, "agent-a49b9a20b48262631.meta.json"), saved("subagent.meta.json"))

	sink := &chattest.Recorder{}
	chattest.Follow(t, readerOf(projects), session, sink)
	chattest.Eventually(t, "the conversation and its subagent's", func() bool {
		_, lines := chattest.Subagents(sink)
		return sink.HistoryEnded() && len(lines["a49b9a20b48262631"]) == 2
	})
	chattest.Saved(t, filepath.Join("testdata", "chat.jsonl"), sink.Entries())
}

func TestTheFirstMessageIsWhatThePersonTyped(t *testing.T) {
	projects := write(t, snapshotLine, caveatLine, clearLine, stdoutLine, promptLine, answerLine,
		`{"type":"user","message":{"role":"user","content":"and the second message is not the first"}}`)
	if got, want := firstPrompt(projects), "Fix the repo picker so it lists archived repos"; got != want {
		t.Fatalf("first prompt = %q, want %q", got, want)
	}
}

func TestAMessageWithAnImageIsItsText(t *testing.T) {
	projects := write(t, `{"type":"user","message":{"role":"user","content":[`+
		`{"type":"image","source":{"type":"base64","media_type":"image/png","data":"iVBORw0KGgo="}},`+
		`{"type":"text","text":"Match this mockup"}]}}`)
	if got := firstPrompt(projects); got != "Match this mockup" {
		t.Fatalf("first prompt = %q, want the text block", got)
	}
}

func TestASlashCommandWithArgumentsReadsAsTyped(t *testing.T) {
	projects := write(t, `{"type":"user","message":{"role":"user","content":"<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>the auth module</command-args>"}}`)
	if got := firstPrompt(projects); got != "/review the auth module" {
		t.Fatalf("first prompt = %q, want the command as typed", got)
	}
}

// Text pasted into the prompt is the person's; the tags Claude Code wraps it
// in are not, and a paste that starts like one of the CLI's own lines is
// still the first message.
func TestAPastedPromptReadsWithoutItsTags(t *testing.T) {
	for _, tc := range []struct{ content, want string }{
		{`Read this:\n<pasted_content id=\"0ef4\">\nStep 1, api.env\n</pasted_content>`, "Read this:\n\nStep 1, api.env"},
		{`<pasted_content id=\"x\">Caveat: a sample log</pasted_content>\nExplain it`, "Caveat: a sample log\nExplain it"},
	} {
		projects := write(t, `{"type":"user","message":{"role":"user","content":"`+tc.content+`"}}`)
		if got := firstPrompt(projects); got != tc.want {
			t.Fatalf("first prompt = %q, want %q", got, tc.want)
		}
	}
}

// A system reminder Claude Code puts on the person's line, before or after
// their words, is the CLI's: the words alone are the first message, and a
// line of reminders only is none.
func TestSystemRemindersAroundThePromptAreLeftOut(t *testing.T) {
	reminder := `<system-reminder>\nThe date changed.\n</system-reminder>`
	for _, tc := range []struct{ name, line, want string }{
		{"before, in blocks", `{"type":"user","message":{"role":"user","content":[{"type":"text","text":"` + reminder + `"},{"type":"text","text":"Fix the picker"}]}}`, "Fix the picker"},
		{"after, in blocks", `{"type":"user","message":{"role":"user","content":[{"type":"text","text":"Fix the picker"},{"type":"text","text":"` + reminder + `"}]}}`, "Fix the picker"},
		{"after, in the string", `{"type":"user","message":{"role":"user","content":"Fix the picker\n\n` + reminder + `"}}`, "Fix the picker"},
		{"alone", `{"type":"user","message":{"role":"user","content":"` + reminder + `"}}`, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := firstPrompt(write(t, tc.line)); got != tc.want {
				t.Fatalf("first prompt = %q, want %q", got, tc.want)
			}
		})
	}
}

// What is not the person's first message never names the session: a tool's
// result, a subagent's conversation, a compaction summary, a background
// task's end.
func TestTheAgentsOwnLinesAreNotAPrompt(t *testing.T) {
	projects := write(t,
		`{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t-1","content":"ok"}]}}`,
		`{"type":"user","isSidechain":true,"message":{"role":"user","content":"Search the codebase for the picker"}}`,
		`{"type":"user","isCompactSummary":true,"message":{"role":"user","content":"This session is being continued"}}`,
		`{"type":"user","message":{"role":"user","content":"<task-notification>\n<status>completed</status>\n<summary>Background command \"Wait\" completed</summary>\n</task-notification>"}}`,
	)
	if got := firstPrompt(projects); got != "" {
		t.Fatalf("first prompt = %q, want none", got)
	}
}

// Claude Code appends as it goes, so the last line may be half written; it is
// read on a later poll, whole.
func TestALineStillBeingWrittenIsLeftForLater(t *testing.T) {
	projects := write(t, snapshotLine)
	path := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer", conversation+".jsonl")
	file, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := file.WriteString(promptLine[:len(promptLine)/2]); err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	if got := firstPrompt(projects); got != "" {
		t.Fatalf("first prompt = %q, want none until the line is whole", got)
	}
}

// A conversation found in two folders (a Claude Code version that encodes the
// working directory differently) is read from the one written last, whatever
// order the folders are listed in.
func TestAConversationInTwoFoldersIsReadFromTheNewest(t *testing.T) {
	projects := write(t, `{"type":"user","message":{"role":"user","content":"the older folder"}}`)
	older := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer", conversation+".jsonl")
	newer := filepath.Join(projects, "-z-renamed-folder", conversation+".jsonl")
	if err := os.MkdirAll(filepath.Dir(newer), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(newer, []byte(promptLine+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	past := time.Now().Add(-time.Hour)
	if err := os.Chtimes(older, past, past); err != nil {
		t.Fatal(err)
	}
	if got, want := firstPrompt(projects), "Fix the repo picker so it lists archived repos"; got != want {
		t.Fatalf("first prompt = %q, want the newest folder's %q", got, want)
	}
}

func TestNoTranscriptIsNoPrompt(t *testing.T) {
	if got := firstPrompt(t.TempDir()); got != "" {
		t.Fatalf("first prompt = %q, want none", got)
	}
}

// The conversation name is joined into a glob, so only a UUID's characters
// are ever looked up, and an agent whose transcript this does not read gets
// nothing rather than Claude Code's.
func TestOnlyAClaudeConversationIsLookedUp(t *testing.T) {
	projects := write(t, promptLine)
	reader := readerOf(projects)
	if got := reader.FirstPrompt(domain.AgentClaude, "*"); got != "" {
		t.Fatalf("a wildcard conversation read %q", got)
	}
	if got := reader.FirstPrompt(domain.AgentCodex, conversation); got != "" {
		t.Fatalf("a Codex session read Claude Code's transcript: %q", got)
	}
}

// A teleported conversation is named by Claude Code, so it is found as the
// newest transcript in the session's folder since the agent opened it: an
// older one there (a conversation before a restart) and one in another
// folder are not it, and Codex, which does not teleport, finds none.
func TestATeleportedConversationIsTheNewestInTheSessionsFolderSinceItOpened(t *testing.T) {
	projects := write(t, promptLine)
	folder := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer")
	opened := time.Now().Add(-time.Minute)
	past := opened.Add(-time.Hour)
	if err := os.Chtimes(filepath.Join(folder, conversation+".jsonl"), past, past); err != nil {
		t.Fatal(err)
	}
	reader := readerOf(projects)
	dir := "/w/sessions/bold-otter-3f9a7k/oppenheimer"
	if got := reader.Teleported(domain.AgentClaude, dir, opened); got != "" {
		t.Fatalf("teleported = %q, want none before the agent writes one", got)
	}

	teleported := "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d"
	if err := os.WriteFile(filepath.Join(folder, teleported+".jsonl"), []byte(promptLine+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	elsewhere := filepath.Join(projects, "-w-sessions-other-session-oppenheimer")
	if err := os.MkdirAll(elsewhere, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(elsewhere, "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e.jsonl"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if got := reader.Teleported(domain.AgentClaude, dir, opened); got != teleported {
		t.Fatalf("teleported = %q, want %q", got, teleported)
	}
	if got := reader.Teleported(domain.AgentCodex, dir, opened); got != "" {
		t.Fatalf("teleported for Codex = %q, want none", got)
	}
}

// What counts as a typed prompt is read the same way by the API, which
// counts a conversation's prompts to rename the session; both suites run the
// cases in testdata/typed-prompts.json.
func TestTypedPromptsMatchTheSharedCases(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("testdata", "typed-prompts.json"))
	if err != nil {
		t.Fatal(err)
	}
	var shared struct {
		Cases []struct{ Case, Text, Typed string } `json:"cases"`
	}
	if err := json.Unmarshal(raw, &shared); err != nil {
		t.Fatal(err)
	}
	for _, tc := range shared.Cases {
		t.Run(tc.Case, func(t *testing.T) {
			content, err := json.Marshal(tc.Text)
			if err != nil {
				t.Fatal(err)
			}
			projects := write(t, `{"type":"user","message":{"role":"user","content":`+string(content)+`}}`)
			if got := firstPrompt(projects); got != tc.Typed {
				t.Fatalf("first prompt = %q, want %q", got, tc.Typed)
			}
		})
	}
}
