package linkhandler

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// The Computer tab's two messages, through the route as the link delivers
// them. What breaks this: a route that handles them but does not claim them
// in Types() (the link drops each as unknown, and every look waits out the
// API's 15 seconds as BOTS_056), or a look that lists a home before it is
// laid out.
func TestTheComputerTabsMessagesAreClaimedAndAnswered(t *testing.T) {
	handler, port := turnHandler(t, fullExec{}, scriptedTurns{})
	for _, kind := range []string{link.TypeBotComputerLook, link.TypeBotComputerRead} {
		if !slices.Contains(handler.Types(), kind) {
			t.Fatalf("Types() = %v, want %s claimed", handler.Types(), kind)
		}
	}
	turn, err := json.Marshal(link.BotTurn{
		Type: link.TypeBotTurn, CommandID: "turn-1", Home: "juno", Message: "hi", Model: "model-placeholder", MaxSeconds: 60,
		TurnID: "t-1", Bot: &link.BotTurnBot{ID: "5f0c6f3e-1111-4c5d-8e6f-70819203b4c5", Name: "Ledger", WorkspaceID: "ws-1"},
		Manual: "# Manual",
	})
	if err != nil {
		t.Fatal(err)
	}
	handler.Handle(link.Message{Type: link.TypeBotTurn, Raw: turn})
	port.jobs.Wait()

	look, err := json.Marshal(link.BotComputerLook{Type: link.TypeBotComputerLook, CommandID: "look-1", Home: "juno"})
	if err != nil {
		t.Fatal(err)
	}
	handler.Handle(link.Message{Type: link.TypeBotComputerLook, Raw: look})
	read, err := json.Marshal(link.BotComputerRead{Type: link.TypeBotComputerRead, CommandID: "read-1", Home: "juno", Path: "AGENTS.md"})
	if err != nil {
		t.Fatal(err)
	}
	handler.Handle(link.Message{Type: link.TypeBotComputerRead, Raw: read})
	port.jobs.Wait()

	var view *link.BotComputerView
	var file *link.BotComputerFile
	for _, message := range port.messages() {
		switch m := message.(type) {
		case link.BotComputerView:
			view = &m
		case link.BotComputerFile:
			file = &m
		}
	}
	if view == nil || !view.LaidOut || !slices.ContainsFunc(view.Entries, func(e link.BotComputerEntry) bool { return e.Path == "AGENTS.md" }) {
		t.Fatalf("view = %#v, failed = %v", view, port.failed)
	}
	if file == nil || file.Text == "" {
		t.Fatalf("file = %#v, failed = %v", file, port.failed)
	}
}

// A home of long paths is cut to fit the link's frame and said to be cut.
// What breaks this: a view encoded past the frame, which the link refuses,
// so the control plane waits out every look as the host not answering.
func TestALargeHomesViewIsCutToFitTheFrame(t *testing.T) {
	workspace := t.TempDir()
	handler, port := turnHandlerIn(t, workspace, fullExec{}, scriptedTurns{})
	turn, err := json.Marshal(link.BotTurn{
		Type: link.TypeBotTurn, CommandID: "turn-1", Home: "juno", Message: "hi", Model: "model-placeholder", MaxSeconds: 60,
		TurnID: "t-1", Bot: &link.BotTurnBot{ID: "5f0c6f3e-1111-4c5d-8e6f-70819203b4c5", Name: "Ledger", WorkspaceID: "ws-1"},
		Manual: "# Manual",
	})
	if err != nil {
		t.Fatal(err)
	}
	handler.Handle(link.Message{Type: link.TypeBotTurn, Raw: turn})
	port.jobs.Wait()
	deep := filepath.Join(workspace, domain.BotsDir, "juno", "files", strings.Repeat("a", 240), strings.Repeat("b", 240), strings.Repeat("c", 240))
	if err := os.MkdirAll(deep, 0o700); err != nil {
		t.Fatal(err)
	}
	for i := range link.BotComputerEntriesMax {
		if err := os.WriteFile(filepath.Join(deep, fmt.Sprintf("%04d-%s.txt", i, strings.Repeat("n", 200))), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	look, err := json.Marshal(link.BotComputerLook{Type: link.TypeBotComputerLook, CommandID: "look-1", Home: "juno"})
	if err != nil {
		t.Fatal(err)
	}
	handler.Handle(link.Message{Type: link.TypeBotComputerLook, Raw: look})
	port.jobs.Wait()
	for _, message := range port.messages() {
		if view, ok := message.(link.BotComputerView); ok {
			frame, err := json.Marshal(view)
			if err != nil || len(frame) > link.MaxFrameBytes || !view.Truncated || len(view.Entries) == 0 {
				t.Fatalf("a view of %d bytes, %d entries, truncated %v", len(frame), len(view.Entries), view.Truncated)
			}
			return
		}
	}
	t.Fatalf("no view; failed %v", port.failed)
}
