package transcript

import (
	"maps"
	"reflect"
	"slices"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// Every agent's chat goes tail first: an attach sends the last turns and the
// console asks for older ones. No agent is let off it. What breaks this: a new
// agent whose chat reads, sends and draws a day's conversation to show its
// end. An agent that follows its conversations itself could still ignore the
// asks it is handed: its own test shows it does not, with chattest.TailFirst.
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
		if !cuts && !follows {
			t.Errorf("%s sends its whole history on every attach: page it (chat.TurnCutter, or chat.Follower)", agent)
		}
	}
}
