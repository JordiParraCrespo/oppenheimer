package app_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/state"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// meteredTranscripts measures whatever the test says each session used.
type meteredTranscripts struct {
	typedTranscripts
	totals map[string]domain.UsageTotals
}

func (m *meteredTranscripts) Usage(session domain.Session) domain.UsageTotals {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.totals[session.ID]
}

func (m *meteredTranscripts) PruneUsage(map[string]bool) {}

func (m *meteredTranscripts) set(id string, totals domain.UsageTotals) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.totals[id] = totals
}

// usageRecorder is the link: it keeps each usage report, and the control
// plane acknowledges them only when the test says so.
type usageRecorder struct {
	promptRecorder
	usageMu sync.Mutex
	reports []domain.UsageReportedPayload
	pending []func()
}

func (r *usageRecorder) UsageReported(_ string, payload domain.UsageReportedPayload, reported func()) {
	r.usageMu.Lock()
	defer r.usageMu.Unlock()
	r.reports = append(r.reports, payload)
	r.pending = append(r.pending, reported)
}

func (r *usageRecorder) ackUsage() {
	r.usageMu.Lock()
	pending := r.pending
	r.pending = nil
	r.usageMu.Unlock()
	for _, reported := range pending {
		reported()
	}
}

func (r *usageRecorder) taken() []domain.UsageReportedPayload {
	r.usageMu.Lock()
	defer r.usageMu.Unlock()
	reports := r.reports
	r.reports = nil
	return reports
}

// A session's usage is reported once a minute at most, only the buckets
// that moved since the control plane last acknowledged them. A report still
// waiting for its acknowledgement is not queued again on each pass, only
// once it has waited past the resend delay. Regression: every bucket of a
// long session sent every minute; a copy queued a minute while the link was
// down, pushing real events out of the reporter at its cap; or a report
// dropped there never sent again.
func TestUsageIsReportedOnlyWhenItMovedOrWasNotAcknowledged(t *testing.T) {
	now := time.Date(2026, 12, 4, 10, 30, 0, 0, time.UTC)
	transcripts := &meteredTranscripts{typedTranscripts: typedTranscripts{typed: map[string]string{}}, totals: map[string]domain.UsageTotals{}}
	link := &usageRecorder{}
	svc, err := app.New(app.Options{
		Terminals: fake.NewTerminals(), Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Store: state.New(state.Options{Dir: t.TempDir()}), Publisher: link, Transcripts: transcripts,
		Places: fake.NewPlaces(), Layout: domain.Layout{Root: "/home/jordi/oppenheimer"},
		Now: func() time.Time { return now },
	})
	if err != nil {
		t.Fatal(err)
	}
	session, err := svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", BaseBranch: "main", Agent: domain.AgentClaude, Launch: domain.Launch{Conversation: conversation},
	})
	if err != nil {
		t.Fatal(err)
	}
	hour := now.Truncate(time.Hour).Unix()
	opus := domain.UsageTokens{Source: conversation, Hour: hour, Model: "claude-opus-5-5", Messages: 1, OutputTokens: 80}
	bash := domain.UsageTool{Source: conversation, Hour: hour, Tool: "Bash", Calls: 1}
	transcripts.set(session.ID, domain.UsageTotals{Tokens: []domain.UsageTokens{opus}, Tools: []domain.UsageTool{bash}})

	svc.ReportUsage()
	if got := link.taken(); len(got) != 1 || len(got[0].Tokens) != 1 || len(got[0].Tools) != 1 {
		t.Fatalf("first pass reported %+v", got)
	}

	now = now.Add(30 * time.Second)
	svc.ReportUsage()
	if got := link.taken(); len(got) != 0 {
		t.Fatalf("a pass within the minute reported %+v", got)
	}

	now = now.Add(time.Minute)
	svc.ReportUsage()
	if got := link.taken(); len(got) != 0 {
		t.Fatalf("a report still waiting for its ack was queued again: %+v", got)
	}

	now = now.Add(30 * time.Minute)
	svc.ReportUsage()
	if got := link.taken(); len(got) != 1 {
		t.Fatalf("a report never acknowledged was not offered again after the resend delay: %+v", got)
	}

	link.ackUsage()
	opus.Messages, opus.OutputTokens = 2, 200
	transcripts.set(session.ID, domain.UsageTotals{Tokens: []domain.UsageTokens{opus}, Tools: []domain.UsageTool{bash}})
	now = now.Add(time.Minute)
	svc.ReportUsage()
	got := link.taken()
	if len(got) != 1 || len(got[0].Tools) != 0 || len(got[0].Tokens) != 1 || got[0].Tokens[0] != opus {
		t.Fatalf("after an ack and a new message, reported %+v, want only the moved token bucket", got)
	}
}

// A session closed between two passes still has its last minute reported:
// its agent's final lines land after the pass before the close. Once the
// close is older than the grace window, it is measured no more.
// Regression: a closed session was dropped at once, its final usage lost.
func TestAClosedSessionsLastUsageIsStillReported(t *testing.T) {
	now := time.Date(2026, 12, 4, 10, 30, 0, 0, time.UTC)
	transcripts := &meteredTranscripts{typedTranscripts: typedTranscripts{typed: map[string]string{}}, totals: map[string]domain.UsageTotals{}}
	link := &usageRecorder{}
	svc, err := app.New(app.Options{
		Terminals: fake.NewTerminals(), Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Store: state.New(state.Options{Dir: t.TempDir()}), Publisher: link, Transcripts: transcripts,
		Places: fake.NewPlaces(), Layout: domain.Layout{Root: "/home/jordi/oppenheimer"},
		Now: func() time.Time { return now },
	})
	if err != nil {
		t.Fatal(err)
	}
	session, err := svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", BaseBranch: "main", Agent: domain.AgentClaude, Launch: domain.Launch{Conversation: conversation},
	})
	if err != nil {
		t.Fatal(err)
	}
	hour := now.Truncate(time.Hour).Unix()
	opus := domain.UsageTokens{Source: conversation, Hour: hour, Model: "claude-opus-5-5", Messages: 1, OutputTokens: 80}
	transcripts.set(session.ID, domain.UsageTotals{Tokens: []domain.UsageTokens{opus}})
	svc.ReportUsage()
	link.taken()
	link.ackUsage()

	opus.Messages, opus.OutputTokens = 2, 300
	transcripts.set(session.ID, domain.UsageTotals{Tokens: []domain.UsageTokens{opus}})
	now = now.Add(20 * time.Second)
	if _, err := svc.Close(context.Background(), session.ID, app.CloseInput{Force: true}); err != nil {
		t.Fatal(err)
	}
	now = now.Add(time.Minute)
	svc.ReportUsage()
	got := link.taken()
	if len(got) != 1 || len(got[0].Tokens) != 1 || got[0].Tokens[0] != opus {
		t.Fatalf("after the close, reported %+v, want the final token bucket", got)
	}
	link.ackUsage()

	opus.Messages = 3
	transcripts.set(session.ID, domain.UsageTotals{Tokens: []domain.UsageTokens{opus}})
	now = now.Add(15 * time.Minute)
	svc.ReportUsage()
	if got := link.taken(); len(got) != 0 {
		t.Fatalf("a session closed long ago was still measured: %+v", got)
	}
}

// Once a new link is up, the totals are sent whole again: the control plane
// may have been updated, and the one before could not correct a bucket it
// acknowledged. A link that keeps dropping has them sent once an hour.
// Regression: a runner updated before the control plane never corrected what
// it had already reported.
func TestUsageIsSentWholeAgainOnANewLink(t *testing.T) {
	now := time.Date(2026, 12, 4, 10, 30, 0, 0, time.UTC)
	transcripts := &meteredTranscripts{typedTranscripts: typedTranscripts{typed: map[string]string{}}, totals: map[string]domain.UsageTotals{}}
	link := &usageRecorder{}
	svc, err := app.New(app.Options{
		Terminals: fake.NewTerminals(), Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Store: state.New(state.Options{Dir: t.TempDir()}), Publisher: link, Transcripts: transcripts,
		Places: fake.NewPlaces(), Layout: domain.Layout{Root: "/home/jordi/oppenheimer"},
		Now: func() time.Time { return now },
	})
	if err != nil {
		t.Fatal(err)
	}
	session, err := svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", BaseBranch: "main", Agent: domain.AgentCodex,
	})
	if err != nil {
		t.Fatal(err)
	}
	bucket := domain.UsageTokens{Source: "fork", Hour: now.Truncate(time.Hour).Unix(), Model: "gpt-6.1-sol", Messages: 1}
	transcripts.set(session.ID, domain.UsageTotals{Counting: 2, Tokens: []domain.UsageTokens{bucket}})
	pass := func(after time.Duration) int {
		now = now.Add(after)
		svc.ReportUsage()
		link.ackUsage()
		return len(link.taken())
	}

	svc.UsageLinkUp()
	if first, quiet := pass(0), pass(2*time.Hour); first != 1 || quiet != 0 {
		t.Fatalf("reports = %d, then %d, want 1 and nothing while the link stays", first, quiet)
	}
	svc.UsageLinkUp()
	if again := pass(time.Minute); again != 1 {
		t.Fatalf("reports on a new link = %d, want the totals again", again)
	}
	svc.UsageLinkUp()
	if soon, later := pass(time.Minute), pass(time.Hour); soon != 0 || later != 1 {
		t.Fatalf("reports after another drop = %d, then %d an hour on, want 0 and 1", soon, later)
	}
}

// OpenCode is asked for its conversation over an API that ends with it, so a
// stop measures it while its terminal is still up. Regression: what a session
// did since the last pass, up to a minute, lost at every stop and close.
func TestAServedSessionIsMeasuredBeforeItsTerminalEnds(t *testing.T) {
	terminals := fake.NewTerminals()
	transcripts := &endingTranscripts{meteredTranscripts: meteredTranscripts{typedTranscripts: typedTranscripts{typed: map[string]string{}}, totals: map[string]domain.UsageTotals{}}, terminals: terminals}
	svc, err := app.New(app.Options{
		Terminals: terminals, Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Store: state.New(state.Options{Dir: t.TempDir()}), Publisher: &usageRecorder{}, Transcripts: transcripts,
		Places: fake.NewPlaces(), Layout: domain.Layout{Root: "/home/jordi/oppenheimer"},
	})
	if err != nil {
		t.Fatal(err)
	}
	session, err := svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", BaseBranch: "main", Agent: domain.AgentOpenCode,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Stop(context.Background(), session.ID); err != nil {
		t.Fatal(err)
	}
	if !transcripts.measuredUp {
		t.Fatal("the session was not measured while its terminal was up")
	}
}

// endingTranscripts notes whether a session was measured with its terminal up.
type endingTranscripts struct {
	meteredTranscripts
	terminals  *fake.Terminals
	measuredUp bool
}

func (e *endingTranscripts) Usage(session domain.Session) domain.UsageTotals {
	up, _ := e.terminals.Has(context.Background(), session.TmuxName())
	e.measuredUp = e.measuredUp || up
	return e.meteredTranscripts.Usage(session)
}
