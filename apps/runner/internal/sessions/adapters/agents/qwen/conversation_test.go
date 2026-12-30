package qwen_test

import (
	"encoding/json"
	"image"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// conversation is the session's own, a UUID.
const conversation = "3f1c2b8e-4a5d-4c6e-9f70-1a2b3c4d5e6f"

// projectFolder is where Qwen Code files the conversations of `/home/dev/src/app`.
const projectFolder = "-home-dev-src-app"

// writeFile writes one more file into the project's chats folder.
func writeFile(t *testing.T, projects, name, body string) {
	t.Helper()
	path := filepath.Join(projects, projectFolder, "chats", name)
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
}

// writeConversation puts a conversation file in a Qwen `projects/` folder, under
// projectFolder, last written at.
func writeConversation(t *testing.T, projects, name, body string, at time.Time) {
	t.Helper()
	dir := filepath.Join(projects, projectFolder, "chats")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, name+".jsonl")
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, at, at); err != nil {
		t.Fatal(err)
	}
}

// A conversation Qwen Code 0.28.4 wrote (testdata, its paths scrubbed):
// a thought and a command, an approved write, a write again, a turn stopped
// before it answered, a command the person refused, a rewind, and a reply.
// It reaches the chat as the transcript lines it already draws, and none of
// the records Qwen keeps for itself does: telemetry, snapshots, the memory
// catalog it hands the model as a user message, the rewind. Regression: an
// empty Chat tab on a Qwen session, the memory catalog drawn as something
// the person said, or a refused command drawn as one that ran.
func TestAQwenConversationReadsAsTheChatsTranscript(t *testing.T) {
	sample, err := os.ReadFile(filepath.Join("testdata", "conversation.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	projects := t.TempDir()
	writeConversation(t, projects, conversation, string(sample), time.Now())
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{QwenProjects: projects}),
		domain.Session{Agent: domain.AgentQwen, Place: domain.PlaceFolder, Folder: "/home/dev/src/app",
			Launch: domain.Launch{Conversation: conversation}}, sink)

	chattest.Eventually(t, "the conversation", func() bool { return len(sink.Entries()) == 20 })
	got := sink.Entries()
	chattest.Saved(t, filepath.Join("testdata", "chat.jsonl"), got)
	var said []string
	for _, entry := range got {
		if encoded, _ := json.Marshal(entry); strings.Contains(string(encoded), "memory catalog") {
			t.Fatalf("entry %v is the memory catalog Qwen keeps for the model", entry)
		}
		if block := chattest.Block(entry); entry["type"] == "user" && block["type"] == "text" {
			said = append(said, block["text"].(string))
		}
	}
	if want := []string{"think, then look around", "please write the hello file", "now write it again",
		"a slow plain one", "plain last words", "a danger command", "plain after rewind"}; strings.Join(said, "|") != strings.Join(want, "|") {
		t.Fatalf("prompts = %q, want %q", said, want)
	}
	first := chattest.Blocks(got[1])
	if len(first) != 3 || first[0]["type"] != "thinking" || first[1]["text"] != "Let me look." || first[2]["name"] != "Bash" {
		t.Fatalf("first reply = %v, want the thought, the text and the command", first)
	}
	if input, _ := first[2]["input"].(map[string]any); input["command"] != "echo hello-from-tool" {
		t.Fatalf("command = %v", first[2]["input"])
	}
	if message, _ := got[1]["message"].(map[string]any); message["model"] != "fake-model" {
		t.Fatalf("reply names model %v, want the one that answered", message["model"])
	}
	if result := chattest.Block(got[2]); result["tool_use_id"] != first[2]["id"] || result["is_error"] == true ||
		!strings.Contains(result["content"].(string), "hello-from-tool") {
		t.Fatalf("result = %v, want the command's output", result)
	}
	write := chattest.Blocks(got[5])
	if input, _ := write[1]["input"].(map[string]any); write[1]["name"] != "Write" || input["file_path"] != "/home/dev/src/app/hello.txt" {
		t.Fatalf("write = %v, want write_file as Write", write)
	}
	refused := chattest.Block(got[17])
	if refused["type"] != "tool_result" || refused["is_error"] != true || !strings.Contains(refused["content"].(string), "did not allow") {
		t.Fatalf("refused = %v, want the refusal as an error", refused)
	}
	if reply := chattest.Block(got[19]); reply["text"] != "Done: plain after rewind" {
		t.Fatalf("last entry = %v, want the reply after the rewind", got[19])
	}
}

// A question reaches the chat as the one its picker is drawn for, naming the
// dialog whose keys answer it, and its answers by question, off the display Qwen 0.28.4 and 0.33.1 store beside the
// text it gives the model (watched), whose names are the short headers.
// Regression: a question answered with Claude Code's keys, or an answered one
// that reads as one with no answer.
func TestAQwenQuestionKeepsWhatThePersonAnswered(t *testing.T) {
	projects := t.TempDir()
	asked := `{"uuid":"q1","type":"assistant","message":{"role":"model","parts":[{"functionCall":{"id":"call_1","name":"ask_user_question",` +
		`"args":{"questions":[{"question":"Which total should an empty wallet have?","header":"Total","multiSelect":false,` +
		`"options":[{"label":"Zero","description":"Adds up to 0"}]}]}}}]}}`
	answered := `{"uuid":"q2","type":"tool_result","message":{"role":"user","parts":[{"functionResponse":{"id":"call_1","name":"ask_user_question",` +
		`"response":{"output":"User has provided the following answers:\n\n**Total**: Say \"none\""}}}]},"toolCallResult":{"callId":"call_1","status":"success",` +
		`"resultDisplay":{"type":"ask_user_question_answers","text":"User has provided the following answers:\n\n**Total**: Say \"none\"",` +
		`"answers":[{"question":"Which total should an empty wallet have?","answer":"Say \"none\""}]},"executionStatus":"success"}}`
	dismissed := `{"uuid":"q3","type":"tool_result","message":{"role":"user","parts":[{"functionResponse":{"id":"call_1","name":"ask_user_question",` +
		`"response":{"error":"[Operation Cancelled] Reason: User did not allow tool call"}}}]},"toolCallResult":{"callId":"call_1","status":"cancelled","executionStatus":"not_started"}}`
	writeConversation(t, projects, conversation, asked+"\n"+answered+"\n"+dismissed+"\n", time.Now())
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{QwenProjects: projects}),
		domain.Session{Agent: domain.AgentQwen, Place: domain.PlaceFolder, Folder: "/home/dev/src/app",
			Launch: domain.Launch{Conversation: conversation}}, sink)

	chattest.Eventually(t, "the question", func() bool { return len(sink.Entries()) == 3 })
	got := sink.Entries()
	call := chattest.Block(got[0])
	if input, _ := call["input"].(map[string]any); call["name"] != "AskUserQuestion" || input["dialog"] != "qwen" {
		t.Fatalf("question = %v, want the call the picker is drawn for, naming Qwen's dialog", call)
	}
	var said struct {
		Answers map[string]string `json:"answers"`
	}
	result := chattest.Block(got[1])
	if err := json.Unmarshal([]byte(result["content"].(string)), &said); err != nil {
		t.Fatalf("answers = %v: %v", result["content"], err)
	}
	if answer := said.Answers["Which total should an empty wallet have?"]; answer != `Say "none"` {
		t.Fatalf("answers = %v, want the person's by question", said.Answers)
	}
	if result := chattest.Block(got[2]); result["is_error"] != true {
		t.Fatalf("dismissed = %v, want an error", result)
	}
}

// A message with an `@file` is stored with the file's contents after what
// the person typed, and one with a hook's context with that context: the
// chat shows what they typed, or the text Qwen kept to show, as Qwen's own
// transcript does. Regression: the Chat tab drawing a referenced file's
// whole body, or a hook's context, as the person's message.
func TestAQwenMessageReadsAsWhatThePersonTyped(t *testing.T) {
	projects := t.TempDir()
	// The parts as Qwen 0.28.4 stored `@a.txt explain this` (watched).
	atFile := `{"uuid":"u1","type":"user","provenance":"real_user","message":{"role":"user","parts":[` +
		`{"text":"@a.txt explain this"},{"text":"\n--- Content from referenced files ---"},` +
		`{"text":"\nContent from a.txt:\n"},{"text":"SECRET FILE BODY\nline2\n"},{"text":"\n--- End of content ---"}]}}`
	hooked := `{"uuid":"u2","type":"user","provenance":"real_user","message":{"role":"user","parts":[` +
		`{"text":"run the tests"},{"text":"<qwen:user-prompt-submit-context>\nbranch is dirty\n</qwen:user-prompt-submit-context>"}]}}`
	shown := `{"uuid":"u3","type":"user","provenance":"real_user","systemPayload":{"displayText":"fix it 🎉"},` +
		`"message":{"role":"user","parts":[{"text":"fix it 🎉 with the pasted image"},{"inlineData":{"mimeType":"image/png","data":"AA=="}}]}}`
	writeConversation(t, projects, conversation, atFile+"\n"+hooked+"\n"+shown+"\n", time.Now())
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{QwenProjects: projects}),
		domain.Session{Agent: domain.AgentQwen, Place: domain.PlaceFolder, Folder: "/home/dev/src/app",
			Launch: domain.Launch{Conversation: conversation}}, sink)

	chattest.Eventually(t, "the messages", func() bool { return len(sink.Entries()) == 3 })
	got := sink.Entries()
	for i, want := range []string{"@a.txt explain this", "run the tests"} {
		if blocks := chattest.Blocks(got[i]); len(blocks) != 1 || blocks[0]["text"] != want {
			t.Fatalf("message %d = %v, want %q alone", i, blocks, want)
		}
	}
	if blocks := chattest.Blocks(got[2]); len(blocks) != 2 || blocks[0]["text"] != "fix it 🎉" || blocks[1]["type"] != "image" {
		t.Fatalf("the shown message = %v, want its text and its image", blocks)
	}
}

// Qwen names the conversation by the session's id at launch, and moves to
// one of its own choosing on a `/clear`, or on a `--continue` (a restart the
// runner could not look for its conversation at). In a worktree session the session's
// conversation is the newest written there since it was created, and not one
// of Qwen's own agents'; in a folder another Qwen may share, only the named
// one is. Regression: the chat and the session's conversation stuck on the
// file from before a `/clear`, or a folder session showing a neighbour's.
func TestAQwenSessionFollowsTheConversationItMovedTo(t *testing.T) {
	projects := t.TempDir()
	created := time.Now().Add(-time.Hour)
	line := `{"uuid":"u1","type":"user","provenance":"real_user","message":{"role":"user","parts":[{"text":"hi"}]}}` + "\n"
	reader := transcript.New(transcript.Options{QwenProjects: projects})
	worktree := domain.Session{Agent: domain.AgentQwen, Place: domain.PlaceWorktree, Worktree: "/home/dev/src/app",
		Created: created, Launch: domain.Launch{Conversation: conversation}}

	// Restarted before the first message: no file by the session's id yet.
	if got := reader.CurrentConversation(worktree); got != conversation {
		t.Fatalf("with nothing written, conversation = %q, want the session's own", got)
	}
	// Nor launched here: Qwen may keep its chats elsewhere, where
	// `--session-id` would find the id taken.
	if got := reader.SavedConversation(worktree); got != domain.SavingUnknown {
		t.Fatalf("with nothing launched here, saved = %v, want SavingUnknown", got)
	}
	writeFile(t, projects, conversation+".runtime.json", "{}")
	if got := reader.SavedConversation(worktree); got != domain.NotSaved {
		t.Fatalf("launched with nothing written, saved = %v, want NotSaved: `--resume <id>` would exit on it", got)
	}
	writeFile(t, projects, filepath.Join("archive", conversation+".jsonl"), line)
	if got := reader.SavedConversation(worktree); got != domain.SavingUnknown {
		t.Fatalf("archived, saved = %v, want SavingUnknown: Qwen refuses the id it archived", got)
	}
	if err := os.Remove(filepath.Join(projects, projectFolder, "chats", "archive", conversation+".jsonl")); err != nil {
		t.Fatal(err)
	}
	fresh := "0b7f6a3e-1111-4c2d-9e8f-000000000001"
	writeConversation(t, projects, fresh, line, created.Add(time.Minute))
	writeConversation(t, projects, "0b7f6a3e-1111-4c2d-9e8f-00000000000e", line, created.Add(-time.Minute))
	if got := reader.CurrentConversation(worktree); got != fresh {
		t.Fatalf("after a fresh --continue, conversation = %q, want %q", got, fresh)
	}

	writeConversation(t, projects, conversation, line, created.Add(2*time.Minute))
	if got := reader.CurrentConversation(worktree); got != conversation {
		t.Fatalf("named, conversation = %q, want %q", got, conversation)
	}
	if got := reader.SavedConversation(worktree); got != domain.Saved {
		t.Fatalf("written, saved = %v, want Saved, so a restart reopens it by id", got)
	}
	cleared := "0b7f6a3e-1111-4c2d-9e8f-000000000002"
	writeConversation(t, projects, cleared, line, created.Add(3*time.Minute))
	writeConversation(t, projects, "0b7f6a3e-1111-4c2d-9e8f-000000000003",
		`{"uuid":"s1","type":"system","subtype":"session_source","systemPayload":{"sourceType":"agent"}}`+"\n"+line, created.Add(4*time.Minute))
	if got := reader.CurrentConversation(worktree); got != cleared {
		t.Fatalf("after a /clear, conversation = %q, want %q and not Qwen's own agent's", got, cleared)
	}

	folder := domain.Session{Agent: domain.AgentQwen, Place: domain.PlaceFolder, Folder: "/home/dev/src/app",
		Created: created, Launch: domain.Launch{Conversation: conversation}}
	if got := reader.CurrentConversation(folder); got != conversation {
		t.Fatalf("in a shared folder, conversation = %q, want only the named one", got)
	}
}

// An image sent to Qwen, which it keeps inline in the message, reaches the
// chat as a picture; one it kept by address stays counted. Regression: "1
// file attached" in place of the image.
func TestAnImageSentToQwenReachesTheChatAsAPreview(t *testing.T) {
	projects := t.TempDir()
	line := `{"uuid":"u1","type":"user","provenance":"real_user","message":{"role":"user","parts":[{"text":"Match this"},` +
		`{"inlineData":{"mimeType":"image/png","data":"` + chattest.Picture(t, 40, 10) + `"}},` +
		`{"fileData":{"mimeType":"image/png","fileUri":"https://example.com/a.png"}}]}}`
	writeConversation(t, projects, conversation, line+"\n", time.Now())
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{QwenProjects: projects}),
		domain.Session{Agent: domain.AgentQwen, Place: domain.PlaceFolder, Folder: "/home/dev/src/app",
			Launch: domain.Launch{Conversation: conversation}}, sink)

	chattest.Eventually(t, "the message", func() bool { return len(sink.Entries()) == 1 })
	if previews := chattest.Previews(t, sink.Entries()[0]); !slices.Equal(previews, []image.Point{{X: 40, Y: 10}, {}}) {
		t.Fatalf("previews = %v, want the inline image's and none for the other", previews)
	}
}
