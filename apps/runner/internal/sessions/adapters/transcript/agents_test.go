package transcript

import (
	"maps"
	"reflect"
	"slices"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// sendsWholeHistory is the agents whose chat still sends every turn on every
// attach. It only shrinks: a new agent's chat goes tail first from its first
// day, and one made to is taken off here.
var sendsWholeHistory = []domain.Agent{
	domain.AgentAntigravity,
	domain.AgentCodex,
	domain.AgentGrok,
	domain.AgentHermes,
	domain.AgentOpenCode,
	domain.AgentZCode,
}

// Every agent's chat goes tail first: an attach sends the last turns and the
// console asks for older ones. What breaks this: a new agent whose chat reads,
// sends and draws a day's conversation to show its end.
func TestEveryAgentsChatGoesTailFirst(t *testing.T) {
	var opts Options
	folders := reflect.ValueOf(&opts).Elem()
	for i := range folders.NumField() {
		if field := folders.Field(i); field.Kind() == reflect.String {
			field.SetString(t.TempDir())
		}
	}
	readers := agentReaders(opts)
	for _, agent := range slices.Sorted(maps.Keys(readers)) {
		_, follows := readers[agent].(chat.Follower)
		_, cuts := readers[agent].(chat.TurnCutter)
		tailFirst, listed := cuts && !follows, slices.Contains(sendsWholeHistory, agent)
		if !tailFirst && !listed {
			t.Errorf("%s sends its whole history on every attach: page it (chat.TurnCutter)", agent)
		}
		if tailFirst && listed {
			t.Errorf("%s goes tail first now: take it off sendsWholeHistory", agent)
		}
	}
}
