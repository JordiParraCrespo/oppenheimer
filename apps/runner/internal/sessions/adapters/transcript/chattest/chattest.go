// Package chattest follows a conversation in a test the way the link does:
// what each coding agent's tests, and the shared reader's, check a chat with.
package chattest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"image"
	"image/jpeg"
	"image/png"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// EntryMax is the most bytes an entry may take in the tests, the link's own.
const EntryMax = 64 << 10

var update = flag.Bool("update", false, "write the saved chats again from what the readers make now")

// Recorder records what a followed conversation emitted, and can refuse the
// first Refuse batches like a full link queue. Mu guards Got.
type Recorder struct {
	Mu      sync.Mutex
	Got     []app.ChatBatch
	Refuse  int
	refused int
}

// Emit is the follower's emit.
func (r *Recorder) Emit(batch app.ChatBatch) error {
	r.Mu.Lock()
	defer r.Mu.Unlock()
	if r.refused < r.Refuse {
		r.refused++
		return errors.New("backpressure")
	}
	r.Got = append(r.Got, app.ChatBatch{
		Reset: batch.Reset, History: batch.History, Before: batch.Before, Older: batch.Older,
		Entries: append([]string(nil), batch.Entries...),
	})
	return nil
}

// Entries is every entry received since the last reset, older pages left out.
func (r *Recorder) Entries() []map[string]any {
	r.Mu.Lock()
	defer r.Mu.Unlock()
	var out []map[string]any
	for _, batch := range r.Got {
		if batch.Reset {
			out = nil
		}
		if batch.Older != "" {
			continue
		}
		for _, entry := range batch.Entries {
			var decoded map[string]any
			_ = json.Unmarshal([]byte(entry), &decoded)
			out = append(out, decoded)
		}
	}
	return out
}

// HistoryEnded is whether the history has all arrived.
func (r *Recorder) HistoryEnded() bool {
	r.Mu.Lock()
	defer r.Mu.Unlock()
	for _, batch := range r.Got {
		if batch.History == app.HistoryEnd {
			return true
		}
	}
	return false
}

// Follower is the part of app.Transcripts a chat is followed through.
type Follower interface {
	Follow(ctx context.Context, session domain.Session, entryMax, batchMax int, asks app.ChatAsks, emit func(app.ChatBatch) error) error
}

// Follow follows a session's chat into sink until the test ends.
func Follow(t *testing.T, reader Follower, session domain.Session, sink *Recorder) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = reader.Follow(ctx, session, EntryMax, 256, app.ChatAsks{}, sink.Emit)
	}()
	t.Cleanup(func() { cancel(); <-done })
}

// Eventually waits for ok, and fails the test when it does not come.
func Eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	// Long enough for a slow machine: only a wait that would fail takes it all.
	deadline := time.Now().Add(20 * time.Second)
	for !ok() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// Subagents are the subagent entries received, by subagent, the last
// of each; and the lines that are a subagent's own, by subagent.
func Subagents(sink *Recorder) (map[string]map[string]any, map[string][]map[string]any) {
	metas, lines := map[string]map[string]any{}, map[string][]map[string]any{}
	for _, entry := range sink.Entries() {
		if entry["type"] == chat.SubagentEntryType {
			metas[entry["id"].(string)] = entry
			continue
		}
		if entry["isSidechain"] == true {
			id, _ := entry["agentId"].(string)
			lines[id] = append(lines[id], entry)
		}
	}
	return metas, lines
}

// Append adds lines to the end of a conversation file.
func Append(t *testing.T, path string, lines ...string) {
	t.Helper()
	file, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600) //nolint:gosec // the test's own file
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = file.Close() }()
	if _, err := file.WriteString(strings.Join(lines, "\n") + "\n"); err != nil {
		t.Fatal(err)
	}
}

// Blocks is every content block of an entry, its content as one text block
// when it is text.
func Blocks(entry map[string]any) []map[string]any {
	message, _ := entry["message"].(map[string]any)
	if text, ok := message["content"].(string); ok {
		return []map[string]any{{"type": "text", "text": text}}
	}
	raw, _ := message["content"].([]any)
	var out []map[string]any
	for _, block := range raw {
		if b, ok := block.(map[string]any); ok {
			out = append(out, b)
		}
	}
	return out
}

// Block is an entry's first content block, or its content when that is text.
func Block(entry map[string]any) map[string]any {
	message, _ := entry["message"].(map[string]any)
	if text, ok := message["content"].(string); ok {
		return map[string]any{"type": "string", "text": text}
	}
	blocks, _ := message["content"].([]any)
	if len(blocks) == 0 {
		return nil
	}
	block, _ := blocks[0].(map[string]any)
	return block
}

// Picture is a PNG w pixels wide and h high, in base64: an image a person
// sends, told from another by its size.
func Picture(t *testing.T, w, h int) string {
	t.Helper()
	var out bytes.Buffer
	if err := png.Encode(&out, image.NewRGBA(image.Rect(0, 0, w, h))); err != nil {
		t.Fatal(err)
	}
	return base64.StdEncoding.EncodeToString(out.Bytes())
}

// Previews is the size of the preview each image of an entry carries, a zero
// point for an image with none.
func Previews(t *testing.T, entry map[string]any) []image.Point {
	t.Helper()
	var sizes []image.Point
	for _, block := range Blocks(entry) {
		if block["type"] != "image" {
			continue
		}
		source, ok := block["source"].(map[string]any)
		if !ok {
			sizes = append(sizes, image.Point{})
			continue
		}
		data, err := base64.StdEncoding.DecodeString(source["data"].(string))
		if err != nil {
			t.Fatal(err)
		}
		config, err := jpeg.DecodeConfig(bytes.NewReader(data))
		if err != nil {
			t.Fatalf("the preview is not a JPEG: %v", err)
		}
		sizes = append(sizes, image.Pt(config.Width, config.Height))
	}
	return sizes
}

// Saved fails the test when the chat's entries are not the ones saved in the
// file at path, one a line. `go test <package> -update` writes the file
// again, for a change to what the chat shows that is meant.
func Saved(t *testing.T, path string, entries []map[string]any) {
	t.Helper()
	var got bytes.Buffer
	lines := json.NewEncoder(&got)
	lines.SetEscapeHTML(false)
	for _, entry := range entries {
		if err := lines.Encode(entry); err != nil {
			t.Fatal(err)
		}
	}
	if *update {
		if err := os.WriteFile(path, got.Bytes(), 0o600); err != nil {
			t.Fatal(err)
		}
		return
	}
	saved, err := os.ReadFile(path) //nolint:gosec // a file in the test's own testdata
	if err != nil {
		t.Fatal(err)
	}
	want := bytes.Split(saved, []byte("\n"))
	for i, line := range bytes.Split(got.Bytes(), []byte("\n")) {
		if i >= len(want) || !bytes.Equal(line, want[i]) {
			t.Fatalf("entry %d is not the one saved in %s (-update writes it again):\n%s", i+1, path, line)
		}
	}
	if n := bytes.Count(got.Bytes(), []byte("\n")); n != len(want)-1 {
		t.Fatalf("the chat has %d entries, %d saved in %s", n, len(want)-1, path)
	}
}
