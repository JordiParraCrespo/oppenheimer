package daemon

import (
	"context"
	"slices"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// oneThread is Codex cloud starting a single thread.
type oneThread struct{}

func (oneThread) Start(context.Context, string, string, string, string) (sessionsdomain.CloudStarted, error) {
	return sessionsdomain.CloudStarted{ID: "thr_a"}, nil
}

func (oneThread) Status(context.Context, string) (string, error) {
	return sessionsdomain.CodexPending, nil
}

// A cloud create says how it goes in the session's log, whichever way it goes.
// Without it the console shows the session starting for ever.
func TestACloudCreateIsToldToTheConsole(t *testing.T) {
	for agent, want := range map[string][]string{
		"codex":       {"session.step", "session.step", "session.step", "session.step", "session.started:thr_a", "agent.observed:working"},
		"antigravity": {"session.step", "session.failed:"}, // it names no project
	} {
		t.Run(agent, func(t *testing.T) {
			sent := &sentEvents{}
			h := &linkHandler{
				daemon: &Daemon{Deps: Deps{Homes: personsHomes{}, Paths: layout.Paths{Home: t.TempDir()}, CodexCloud: oneThread{}}},
				logger: quietLogger(), life: context.Background(), client: sent,
			}
			h.reporter = link.NewReporter("run-test", sent, h.logger)
			h.startCloud()
			h.create(t.Context(), link.SessionCreate{
				CommandID: "c-1", SessionID: "s-1", Agent: agent, Prompt: "Fix the wallet list",
				Checkouts: []link.Checkout{{RepositoryFullName: "acme-labs/xrp-mobile", BaseBranch: "develop"}},
				Cloud:     &link.SessionCreateCloud{},
			})

			got := []string{}
			for _, event := range sent.take() {
				if event.kind == link.SessionStepKind {
					got = append(got, event.kind)
				} else {
					got = append(got, event.kind+":"+stateOf(event))
				}
			}
			if !slices.Equal(got, want) {
				t.Fatalf("told %q, want %q", got, want)
			}
		})
	}
}
