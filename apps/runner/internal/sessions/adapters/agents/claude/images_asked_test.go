package claude_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image/jpeg"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// A console that asks for a chat's images gets each one named in its entry,
// by where it is, and its preview when it asks. Regression: every screenshot
// was decoded and sent on each attach and each older page, most of the time an
// older page took.

// imageAsker follows a chat as a console that asks for its images, and keeps
// what it was answered. It refuses the first answer, like a full link queue.
type imageAsker struct {
	chattest.Recorder
	asks chan app.ChatImageRef

	mu      sync.Mutex
	refused bool
	got     []app.ChatImage
	at      []time.Time
}

func (a *imageAsker) take(image app.ChatImage) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	if !a.refused {
		a.refused = true
		return errors.New("backpressure")
	}
	a.got, a.at = append(a.got, image), append(a.at, time.Now())
	return nil
}

// ask is the answer to one ask.
func (a *imageAsker) ask(t *testing.T, ref app.ChatImageRef) app.ChatImage {
	t.Helper()
	a.asks <- ref
	var answer app.ChatImage
	chattest.Eventually(t, "the image", func() bool {
		a.mu.Lock()
		defer a.mu.Unlock()
		if len(a.got) == 0 {
			return false
		}
		answer, a.got = a.got[0], nil
		return true
	})
	return answer
}

func followImages(t *testing.T, projects string) *imageAsker {
	t.Helper()
	a := &imageAsker{asks: make(chan app.ChatImageRef, 4)}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = readerOf(projects).Follow(ctx, session, chattest.EntryMax, 256,
			app.ChatAsks{Images: a.asks, Image: a.take, ImageMax: 32 << 10}, a.Emit)
	}()
	t.Cleanup(func() { cancel(); <-done })
	return a
}

// refOf reads the name an entry gives an image.
func refOf(t *testing.T, image map[string]any) app.ChatImageRef {
	t.Helper()
	if image["source"] != nil {
		t.Fatal("a named image carries its preview too")
	}
	named, ok := image["ref"].(map[string]any)
	if !ok {
		t.Fatalf("no name on image %v", image)
	}
	number := func(key string) int { return int(named[key].(float64)) }
	return app.ChatImageRef{At: int64(number("at")), Index: number("index")}
}

func widthOf(t *testing.T, answer app.ChatImage) int {
	t.Helper()
	data, err := base64.StdEncoding.DecodeString(answer.Data)
	if err != nil || len(answer.Data) == 0 || len(answer.Data) > 32<<10 {
		t.Fatalf("the preview is %d bytes of base64: %v", len(answer.Data), err)
	}
	config, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	return config.Width
}

func imageJSON(data string) string {
	return `{"type":"image","source":{"type":"base64","media_type":"image/png","data":"` + data + `"}}`
}

func TestAnImageIsNamedInTheChatAndPreviewedWhenAsked(t *testing.T) {
	shots := `{"type":"user","uuid":"r","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":[` +
		imageJSON(chattest.Picture(t, 30, 20)) + `,` + imageJSON("UklGRg==") + `,` + imageJSON(chattest.Picture(t, 50, 40)) + `]}]}}`
	pasted := `{"type":"user","uuid":"p","message":{"role":"user","content":[{"type":"text","text":"like this"},` + imageJSON(chattest.Picture(t, 60, 10)) + `]}}`
	a := followImages(t, write(t, snapshotLine, shots, pasted))
	chattest.Eventually(t, "the history", func() bool { return len(a.Entries()) == 2 })

	images := chattest.Block(a.Entries()[0])["images"].([]any)
	if len(images) != 3 {
		t.Fatalf("%d images on the result, want 3", len(images))
	}
	if unread := images[1].(map[string]any); unread["ref"] != nil || unread["source"] != nil {
		t.Fatalf("an image the host cannot read is named to be asked for: %v", unread)
	}
	ref := refOf(t, images[2].(map[string]any))
	if ref.At != int64(len(snapshotLine)+1) || ref.Index != 2 {
		t.Fatalf("the third image is named %+v", ref)
	}
	answer := a.ask(t, ref)
	if answer.Ref != ref || widthOf(t, answer) != 50 {
		t.Fatalf("asked for %v, answered %v, %d wide", ref, answer.Ref, widthOf(t, answer))
	}

	ref = refOf(t, chattest.Blocks(a.Entries()[1])[1])
	if got := widthOf(t, a.ask(t, ref)); got != 60 {
		t.Fatalf("the pasted image came %d wide, want 60", got)
	}
}

// A line read after the history says where it starts too, and so does one read
// in two halves.
func TestAnImageAppendedLaterIsNamedWhereItsLineStarts(t *testing.T) {
	projects := write(t, promptLine)
	a := followImages(t, projects)
	chattest.Eventually(t, "the history", func() bool { return a.HistoryEnded() })
	path := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer", conversation+".jsonl")
	line := `{"type":"user","uuid":"p","message":{"role":"user","content":[` + imageJSON(chattest.Picture(t, 70, 10)) + `]}}`
	file, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := file.WriteString(answerLine + "\n" + line[:40]); err != nil {
		t.Fatal(err)
	}
	chattest.Eventually(t, "the reply", func() bool { return len(a.Entries()) == 2 })
	if _, err := file.WriteString(line[40:] + "\n"); err != nil {
		t.Fatal(err)
	}
	_ = file.Close()
	chattest.Eventually(t, "the image's line", func() bool { return len(a.Entries()) == 3 })
	ref := refOf(t, chattest.Blocks(a.Entries()[2])[0])
	if got := widthOf(t, a.ask(t, ref)); got != 70 {
		t.Fatalf("the image came %d wide, want 70", got)
	}
}

// Nothing at a reference is an answer with no image, never silence: the
// console would wait on it.
func TestAnImageThatIsNotThereIsAnsweredWithNone(t *testing.T) {
	a := followImages(t, write(t, promptLine, answerLine))
	chattest.Eventually(t, "the history", func() bool { return a.HistoryEnded() })
	for name, ref := range map[string]app.ChatImageRef{
		"inside a line":         {At: 3},
		"past the end":          {At: 1 << 40},
		"no image in the line":  {At: 0, Index: 0},
		"an unknown subagent":   {At: 0, AgentID: "../../" + conversation},
		"a negative place":      {At: 0, Index: -1},
		"before the transcript": {At: -1},
	} {
		if answer := a.ask(t, ref); answer.Data != "" || answer.Ref != ref {
			t.Fatalf("%s was answered %d bytes for %v", name, len(answer.Data), answer.Ref)
		}
	}
}

func TestASubagentsImageIsReadFromItsOwnTranscript(t *testing.T) {
	projects := write(t, promptLine)
	dir := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer", conversation, "subagents")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(dir, "agent-c3.jsonl"),
		`{"type":"user","isSidechain":true,"agentId":"c3","uuid":"s-1","message":{"role":"user","content":"Look"}}`,
		strings.Replace(`{"type":"user","isSidechain":true,"agentId":"c3","uuid":"s-2","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":[IMAGE]}]}}`,
			"IMAGE", imageJSON(chattest.Picture(t, 80, 10)), 1))
	writeFile(t, filepath.Join(dir, "agent-c3.meta.json"), `{"agentType":"Explore","toolUseId":"toolu_agent","finished":true}`)
	a := followImages(t, projects)
	chattest.Eventually(t, "the subagent's lines", func() bool {
		_, lines := chattest.Subagents(&a.Recorder)
		return len(lines["c3"]) == 2
	})
	_, lines := chattest.Subagents(&a.Recorder)
	ref := refOf(t, chattest.Block(lines["c3"][1])["images"].([]any)[0].(map[string]any))
	ref.AgentID = "c3"
	if got := widthOf(t, a.ask(t, ref)); got != 80 {
		t.Fatalf("the image came %d wide, want 80", got)
	}
}

// The console asks for several images at once. What breaks this: an ask taken
// while the answer before it still waits to leave, which would lose that
// answer, or answers sent back to back ahead of the owner's terminal.
func TestImagesAskedForAtOnceAreEachAnsweredWithTimeBetween(t *testing.T) {
	var lines []string
	for range 4 {
		lines = append(lines, `{"type":"user","uuid":"p","message":{"role":"user","content":[`+imageJSON(chattest.Picture(t, 20, 10))+`]}}`)
	}
	a := followImages(t, write(t, lines...))
	chattest.Eventually(t, "the history", func() bool { return len(a.Entries()) == len(lines) })
	var refs []app.ChatImageRef
	for _, entry := range a.Entries() {
		refs = append(refs, refOf(t, chattest.Blocks(entry)[0]))
		a.asks <- refs[len(refs)-1]
	}
	chattest.Eventually(t, "every answer", func() bool {
		a.mu.Lock()
		defer a.mu.Unlock()
		return len(a.got) == len(refs)
	})
	for i, answer := range a.got {
		if answer.Ref != refs[i] || answer.Data == "" {
			t.Errorf("answer %d is %d bytes for %v, want the image at %v", i, len(answer.Data), answer.Ref, refs[i])
		}
		if i > 0 && a.at[i].Sub(a.at[i-1]) < 45*time.Millisecond {
			t.Errorf("answer %d left %v after the one before", i, a.at[i].Sub(a.at[i-1]))
		}
	}
}

// A message whose images' names would take it past what an entry may hold is
// sent without them, never dropped.
func TestAMessageWithNoRoomForItsImagesNamesIsStillSent(t *testing.T) {
	projects := write(t, `{"type":"user","uuid":"p","message":{"role":"user","content":[{"type":"text","text":"like this"},`+imageJSON(chattest.Picture(t, 20, 10))+`]}}`)
	named := followImages(t, projects)
	chattest.Eventually(t, "the history", named.HistoryEnded)
	entry := named.Entries()[0]
	delete(chattest.Blocks(entry)[1], "ref")
	bare, err := json.Marshal(entry)
	if err != nil {
		t.Fatal(err)
	}

	tight := &imageAsker{asks: make(chan app.ChatImageRef)}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = readerOf(projects).Follow(ctx, session, len(bare), 256, app.ChatAsks{Images: tight.asks, Image: tight.take, ImageMax: 32 << 10}, tight.Emit)
	}()
	t.Cleanup(func() { cancel(); <-done })
	chattest.Eventually(t, "the history", tight.HistoryEnded)
	if got := tight.Entries(); len(got) != 1 || chattest.Blocks(got[0])[1]["ref"] != nil {
		t.Fatalf("entries = %v, want the message without its image's name", got)
	}
}
