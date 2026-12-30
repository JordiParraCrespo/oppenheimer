package transcript_test

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A Claude Code conversation is sent tail first: an attach sends its last
// 40 turns and where they start, and each offset the console asks for is
// answered with the 40 turns before it. Regression: a long conversation
// was read, previewed and sent whole on every attach to draw its end.

// turnLines is n turns of a conversation, each the person's prompt, a tool
// call, its result and the reply: four lines, and only the first opens it.
func turnLines(n int) []string {
	var lines []string
	for i := range n {
		lines = append(lines,
			fmt.Sprintf(`{"type":"user","uuid":"p%d","message":{"role":"user","content":"Prompt %d"}}`, i, i),
			fmt.Sprintf(`{"type":"assistant","uuid":"c%d","message":{"role":"assistant","content":[{"type":"tool_use","id":"t%d","name":"Bash","input":{"command":"ls"}}]}}`, i, i),
			fmt.Sprintf(`{"type":"user","uuid":"r%d","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t%d","content":"ok"}]}}`, i, i),
			fmt.Sprintf(`{"type":"assistant","uuid":"a%d","message":{"role":"assistant","content":[{"type":"text","text":"Reply %d"}]}}`, i, i),
		)
	}
	return lines
}

// offsetOf is where line i of lines starts in the file write made of them.
func offsetOf(lines []string, i int) int64 {
	var at int64
	for _, line := range lines[:i] {
		at += int64(len(line) + 1)
	}
	return at
}

func followAsking(t *testing.T, projects string, sink *batches) chan<- int64 {
	t.Helper()
	older := make(chan int64, 1)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = transcript.New(transcript.Options{ClaudeProjects: projects}).
			Follow(ctx, domain.Session{Agent: domain.AgentClaude, Launch: domain.Launch{Conversation: conversation}}, 64<<10, 256, app.ChatAsks{Older: older}, sink.Emit)
	}()
	t.Cleanup(func() { cancel(); <-done })
	return older
}

// uuids is the uuid of each entry in the batches, in order.
func uuids(got []app.ChatBatch) []string {
	var out []string
	for _, batch := range got {
		for _, entry := range batch.Entries {
			var decoded struct {
				UUID string `json:"uuid"`
			}
			_ = json.Unmarshal([]byte(entry), &decoded)
			out = append(out, decoded.UUID)
		}
	}
	return out
}

// page is the older page received after the history: its batches, once the
// one that ends it has come.
func olderPage(t *testing.T, b *batches, from int) []app.ChatBatch {
	t.Helper()
	eventually(t, "the older page", func() bool {
		b.Mu.Lock()
		defer b.Mu.Unlock()
		for _, batch := range b.Got[from:] {
			if batch.Older == app.HistoryEnd {
				return true
			}
		}
		return false
	})
	b.Mu.Lock()
	defer b.Mu.Unlock()
	var page []app.ChatBatch
	for _, batch := range b.Got[from:] {
		if batch.Older != "" {
			page = append(page, batch)
		}
	}
	return page
}

func TestAnAttachSendsTheLastTurnsFromWhereTheFirstOfThemOpens(t *testing.T) {
	lines := turnLines(100)
	projects := write(t, lines...)
	sink := &batches{}
	followAsking(t, projects, sink)
	eventually(t, "the tail", func() bool { return len(sink.Entries()) == 160 })

	sink.Mu.Lock()
	defer sink.Mu.Unlock()
	first := sink.Got[0]
	if !first.Reset || first.Before != offsetOf(lines, 240) {
		t.Fatalf("the tail's reset says it starts at %d, not at turn 60's prompt (%d)", first.Before, offsetOf(lines, 240))
	}
	if got := uuids(sink.Got); got[0] != "p60" || got[len(got)-1] != "a99" {
		t.Fatalf("the tail runs %s..%s, not p60..a99", got[0], got[len(got)-1])
	}
}

// A reader that cannot ask for older turns (a console or control plane
// older than the runner, which updates on its own) gets the whole history.
// Regression: a new runner cut every conversation to its tail for a
// console with no way to scroll back past it.
func TestAReaderThatCannotAskGetsTheWholeHistory(t *testing.T) {
	lines := turnLines(100)
	projects := write(t, lines...)
	sink := &batches{}
	follow(t, projects, sink)
	eventually(t, "the whole history", func() bool { return len(sink.Entries()) == 400 })
	sink.Mu.Lock()
	defer sink.Mu.Unlock()
	if sink.Got[0].Before != 0 {
		t.Fatalf("a history sent whole says it starts at %d", sink.Got[0].Before)
	}
}

func TestAShortConversationIsSentWholeWithNothingOlder(t *testing.T) {
	projects := write(t, turnLines(10)...)
	sink := &batches{}
	followAsking(t, projects, sink)
	eventually(t, "the history", func() bool { return len(sink.Entries()) == 40 })
	sink.Mu.Lock()
	defer sink.Mu.Unlock()
	if sink.Got[0].Before != 0 {
		t.Fatalf("a conversation sent whole says it starts at %d", sink.Got[0].Before)
	}
}

func TestEachOffsetAskedIsAnsweredWithTheTurnsBeforeIt(t *testing.T) {
	lines := turnLines(100)
	projects := write(t, lines...)
	sink := &batches{}
	older := followAsking(t, projects, sink)
	eventually(t, "the tail", func() bool { return len(sink.Entries()) == 160 })

	sink.Mu.Lock()
	from := len(sink.Got)
	sink.Mu.Unlock()
	older <- offsetOf(lines, 240)
	page := olderPage(t, sink, from)
	if got := uuids(page); len(got) != 160 || got[0] != "p20" || got[len(got)-1] != "a59" {
		t.Fatalf("the first older page is %d entries from %v, not turns 20..59", len(got), got[:1])
	}
	last := page[len(page)-1]
	if last.Before != offsetOf(lines, 80) {
		t.Fatalf("the page says it starts at %d, not at turn 20's prompt (%d)", last.Before, offsetOf(lines, 80))
	}
	for _, batch := range page[:len(page)-1] {
		if batch.Older != app.HistoryMore || batch.Reset {
			t.Fatalf("a batch before the page's last says older %q, reset %v", batch.Older, batch.Reset)
		}
	}

	sink.Mu.Lock()
	from = len(sink.Got)
	sink.Mu.Unlock()
	older <- last.Before
	page = olderPage(t, sink, from)
	if got := uuids(page); len(got) != 80 || got[0] != "p0" {
		t.Fatalf("the last older page is %d entries from %v, not turns 0..19", len(got), got[:1])
	}
	if page[len(page)-1].Before != 0 {
		t.Fatalf("the page that reaches the first line says %d is older", page[len(page)-1].Before)
	}
	// What the console holds live is untouched by the pages.
	if n := len(sink.Entries()); n != 160 {
		t.Fatalf("the pages changed the live history: %d entries", n)
	}
}

func TestAnOffsetThatIsNotALineStartIsAnsweredWithNothingOlder(t *testing.T) {
	lines := turnLines(100)
	projects := write(t, lines...)
	sink := &batches{}
	older := followAsking(t, projects, sink)
	eventually(t, "the tail", func() bool { return len(sink.Entries()) == 160 })
	sink.Mu.Lock()
	from := len(sink.Got)
	sink.Mu.Unlock()
	older <- offsetOf(lines, 240) + 3
	page := olderPage(t, sink, from)
	if len(uuids(page)) != 0 || page[len(page)-1].Before != 0 {
		t.Fatalf("an offset inside a line was answered with %d entries, before %d", len(uuids(page)), page[len(page)-1].Before)
	}
}

func TestATurnLongerThanOneReadIsCutAtALine(t *testing.T) {
	// One prompt, then 6MB of the agent's work with no other prompt: the
	// tail cannot reach a turn's opening, so it starts at the first whole
	// line of the read, never inside one.
	filler := strings.Repeat("z", 200<<10)
	lines := []string{`{"type":"user","uuid":"p0","message":{"role":"user","content":"Go"}}`}
	for i := range 30 {
		lines = append(lines, fmt.Sprintf(`{"type":"assistant","uuid":"a%d","message":{"role":"assistant","content":[{"type":"text","text":"%s"}]}}`, i, filler))
	}
	projects := write(t, lines...)
	sink := &batches{}
	followAsking(t, projects, sink)
	eventually(t, "the tail", func() bool {
		sink.Mu.Lock()
		defer sink.Mu.Unlock()
		return len(sink.Got) > 0 && sink.Got[len(sink.Got)-1].History == app.HistoryEnd
	})
	sink.Mu.Lock()
	defer sink.Mu.Unlock()
	before := sink.Got[0].Before
	starts := false
	for i := range lines {
		starts = starts || offsetOf(lines, i) == before
	}
	if before == 0 || !starts {
		t.Fatalf("the tail starts at %d, not at a line past the first", before)
	}
}

// heavyTurns is n turns that each read a screenshot of size bytes, which the
// chat only names, and say reply.
func heavyTurns(n, size int, reply string) []string {
	shot := strings.Repeat("A", size)
	var lines []string
	for i := range n {
		lines = append(lines,
			fmt.Sprintf(`{"type":"user","uuid":"p%d","message":{"role":"user","content":"Prompt %d"}}`, i, i),
			fmt.Sprintf(`{"type":"user","uuid":"r%d","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t%d","content":[{"type":"image","source":{"type":"base64","media_type":"image/png","data":"%s"}}]}]}}`, i, i, shot),
			fmt.Sprintf(`{"type":"assistant","uuid":"a%d","message":{"role":"assistant","content":[{"type":"text","text":"%s"}]}}`, i, reply),
		)
	}
	return lines
}

// askPage asks for the turns before before, and gives the page's uuids, what
// it sent and where it says it starts.
func askPage(t *testing.T, sink *batches, older chan<- int64, before int64) (got []string, sent int, start int64) {
	t.Helper()
	sink.Mu.Lock()
	from := len(sink.Got)
	sink.Mu.Unlock()
	older <- before
	page := olderPage(t, sink, from)
	for _, batch := range page {
		for _, entry := range batch.Entries {
			sent += len(entry)
		}
	}
	return uuids(page), sent, page[len(page)-1].Before
}

// Regression: a page stopped at 4MB of transcript, which a few screenshots
// fill, so a reader scrolling up got a turn or two at a time.
func TestAPageOfScreenshotsHoldsItsFortyTurns(t *testing.T) {
	lines := heavyTurns(60, 200<<10, "Done")
	sink := &batches{}
	older := followAsking(t, write(t, lines...), sink)
	eventually(t, "the tail", func() bool { return len(sink.Entries()) > 0 })

	got, _, start := askPage(t, sink, older, offsetOf(lines, 50*3))
	if len(got) != 120 || got[0] != "p10" || got[119] != "a49" || start != offsetOf(lines, 30) {
		t.Fatalf("the page is %d entries from %v, starting at %d: not turns 10..49", len(got), got[:1], start)
	}
}

func TestAPageStopsBeforeTheTurnThatWouldSendTooMuch(t *testing.T) {
	// 60KB a turn: 2MB is reached at 34 of them, and the next page goes on
	// from there with none lost.
	lines := heavyTurns(60, 10, strings.Repeat("z", 60<<10))
	sink := &batches{}
	older := followAsking(t, write(t, lines...), sink)
	eventually(t, "the tail", func() bool { return len(sink.Entries()) > 0 })

	end, last := offsetOf(lines, 60*3), 59
	for end > 0 {
		got, sent, start := askPage(t, sink, older, end)
		if sent > 2<<20 || len(got) == 0 || got[len(got)-1] != fmt.Sprintf("a%d", last) {
			t.Fatalf("a page of %d bytes ends on %v, want a%d within 2MB", sent, got[len(got)-1:], last)
		}
		if !strings.HasPrefix(got[0], "p") {
			t.Fatalf("a page starts at %s, inside a turn", got[0])
		}
		_, _ = fmt.Sscanf(got[0], "p%d", &last)
		last--
		end = start
	}
	if last != -1 {
		t.Fatalf("the pages stop at turn %d", last+1)
	}
}

func TestATurnThatSendsTooMuchIsPagedALineAtATime(t *testing.T) {
	// Short turns, then a prompt and 6MB of the agent's words: the pages are
	// cut inside that turn, and together hold every line once. What breaks
	// this: a cut turn's first lines skipped for the short turns before it.
	lines := append(turnLines(5), `{"type":"user","uuid":"big","message":{"role":"user","content":"Go"}}`)
	for i := range 100 {
		lines = append(lines, fmt.Sprintf(`{"type":"assistant","uuid":"b%d","message":{"role":"assistant","content":[{"type":"text","text":"%s"}]}}`, i, strings.Repeat("z", 60<<10)))
	}
	sink := &batches{}
	older := followAsking(t, write(t, lines...), sink)
	eventually(t, "the tail", func() bool { return len(sink.Entries()) > 0 })

	var all []string
	for end := offsetOf(lines, len(lines)); end > 0; {
		got, sent, start := askPage(t, sink, older, end)
		if sent > 2<<20 || len(got) == 0 || start >= end {
			t.Fatalf("a page of %d bytes and %d entries starts at %d, asked before %d", sent, len(got), start, end)
		}
		all = append(got, all...)
		end = start
	}
	want := uuids([]app.ChatBatch{{Entries: lines}})
	if !slices.Equal(all, want) {
		t.Fatalf("the pages hold %d lines of %d", len(all), len(want))
	}
}
