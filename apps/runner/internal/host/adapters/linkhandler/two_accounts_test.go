package linkhandler

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/jobproc"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link/linktest"
)

// twoAccounts is one machine's host service with a link of each of two
// accounts. Ada's is made first, so Bob's is the newest link.
type twoAccounts struct {
	options          app.Options
	host             *app.Service
	turns            *configReadingTurns
	bridge           *ToolBridge
	ada, bob         *Handler
	adaPort, bobPort *recordingPort
}

func newTwoAccounts(t *testing.T) *twoAccounts {
	t.Helper()
	life, unpair := context.WithCancel(context.Background())
	m := &twoAccounts{
		turns: &configReadingTurns{started: make(chan struct{}, 2)}, bridge: NewToolBridge(),
		adaPort: &recordingPort{life: life}, bobPort: &recordingPort{life: life},
	}
	m.options = app.Options{
		Prober: fake.New(), WorkspaceRoot: t.TempDir(), ExecPolicies: fullExec{}, BotTurns: m.turns,
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
		BotHomes:  &countingRepo{}, BotState: t.TempDir(), BotJobs: jobproc.Processes{},
		RunnerPath: "/opt/oppenheimer/runner", Socket: "/run/oppenheimer.sock",
	}
	m.host = app.New(m.options)
	m.ada = New(m.host, m.adaPort, "ada", nil).WithTools(m.bridge)
	m.bob = New(m.host, m.bobPort, "bob", nil).WithTools(m.bridge)
	t.Cleanup(func() {
		unpair()
		m.adaPort.jobs.Wait()
		m.bobPort.jobs.Wait()
	})
	return m
}

// open runs a turn of home on the handler's link and waits until it has started.
func (m *twoAccounts) open(t *testing.T, on *Handler, home, id string) {
	t.Helper()
	body, err := json.Marshal(link.BotTurn{
		Type: link.TypeBotTurn, CommandID: id, Home: home, Message: "hi", Model: "model-placeholder", MaxSeconds: 60, Tools: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	linktest.Deliver(t, on, link.Message{Type: link.TypeBotTurn, Raw: body})
	<-m.turns.started
}

func (m *twoAccounts) stop(t *testing.T, on *Handler, port *recordingPort, id string) {
	t.Helper()
	body, _ := json.Marshal(link.BotTurnStop{Type: link.TypeBotTurnStop, CommandID: id})
	linktest.Deliver(t, on, link.Message{Type: link.TypeBotTurnStop, Raw: body})
	port.jobs.Wait()
}

func (m *twoAccounts) job(t *testing.T, host *app.Service, home string) domain.BotJob {
	t.Helper()
	job, err := host.StartJob(context.Background(), domain.BotJobStart{Home: home, Bot: "bot-" + home, Name: "report", Command: []string{"true"}})
	if err != nil {
		t.Fatal(err)
	}
	return job
}

func sentCount[T any](port *recordingPort, match func(T) bool) int {
	count := 0
	for _, message := range port.messages() {
		if m, ok := message.(T); ok && match(m) {
			count++
		}
	}
	return count
}

// What breaks this: one link kept for every account's turns, so a bot asks its
// tools on a link whose host runs no such turn, and is told the turn is over.
func TestABotsToolsAreAskedOnTheLinkItsTurnCameOn(t *testing.T) {
	m := newTwoAccounts(t)
	m.open(t, m.ada, "juno", "turn-of-ada")
	m.open(t, m.bob, "vera", "turn-of-bob")

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	for _, home := range []string{"juno", "vera"} {
		go func() { _, _ = m.bridge.List(ctx, home) }()
	}

	for port, turn := range map[*recordingPort]string{m.adaPort: "turn-of-ada", m.bobPort: "turn-of-bob"} {
		if list := sentOf[link.BotToolList](t, port); list.CommandID != turn {
			t.Errorf("the link of %s was asked about %q", turn, list.CommandID)
		}
	}
}

// What breaks this: a job's end told by whichever account's watcher looks
// first, and marked told, so the bot that waits for it is not woken.
func TestAJobsEndAndItsBackupAreToldOnItsOwnAccountsLinkOnly(t *testing.T) {
	m := newTwoAccounts(t)
	m.bob.LinkUp()
	m.ada.LinkUp()
	m.open(t, m.ada, "juno", "turn-of-ada")
	job := m.job(t, m.host, "juno")
	m.stop(t, m.ada, m.adaPort, "turn-of-ada")

	isEnd := func(end link.BotJobEnded) bool { return end.Job.ID == job.ID }
	isBackup := func(b link.BotHomeBackup) bool { return b.Step == domain.BotJobCommitMessage(job.ID) }
	// The sweep marks the job told only after its backup is sent, and only
	// a job marked told is told again; both must have happened.
	told := func() bool {
		return sentCount(m.adaPort, isBackup) > 0 && len(m.host.RecentJobEnds("ada", time.Now().Add(-time.Hour))) > 0
	}
	deadline := time.Now().Add(15 * time.Second)
	for !told() && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	m.bob.retellJobs()
	if ends, backups := sentCount(m.adaPort, isEnd), sentCount(m.adaPort, isBackup); ends != 1 || backups != 1 {
		t.Errorf("its own account was told %d ends and %d backups, want one of each", ends, backups)
	}
	if ends, backups := sentCount(m.bobPort, isEnd), sentCount(m.bobPort, isBackup); ends+backups != 0 {
		t.Errorf("the other account was told %d ends and %d backups", ends, backups)
	}
	m.ada.retellJobs()
	if sentCount(m.adaPort, isEnd) != 2 {
		t.Error("a new link of its account was not told again")
	}
}

// What breaks this: an account kept in memory, or the first one kept for good.
func TestAJobStartedAfterARestartIsOfTheAccountWhoseTurnRanLast(t *testing.T) {
	m := newTwoAccounts(t)
	m.open(t, m.ada, "juno", "turn-of-ada")
	m.stop(t, m.ada, m.adaPort, "turn-of-ada")
	m.open(t, m.bob, "juno", "turn-of-bob")
	m.stop(t, m.bob, m.bobPort, "turn-of-bob")

	if job := m.job(t, app.New(m.options), "juno"); job.Account != "bob" {
		t.Fatalf("the job is of %q", job.Account)
	}
}
