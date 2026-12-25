package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"net"
	"net/http"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/localapi"
)

// `runner mcp --bot <home>` is the turn's Oppenheimer tools as Claude Code
// reads them: each tool's schema as the control plane wrote it, the ones it
// must keep loaded marked so, and a call carries its arguments untouched and
// Claude Code's id for it (which the control plane hangs the call's cards
// on), and answers the tool's text and pictures. A refusal from the daemon
// (no turn running) is an error result the model reads, not a dead server.
func TestTheBotMCPServerOffersTheTurnsToolsAndCarriesItsCalls(t *testing.T) {
	socket := filepath.Join(t.TempDir(), "runner.sock")
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	var calls []localapi.ToolCallRequest
	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/bots/juno/tools/list", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"tools":[` +
			`{"name":"react","description":"React to a message.","inputSchema":"{\"type\":\"object\",\"properties\":{\"emoji\":{\"type\":\"string\"}}}","readOnly":false,"alwaysLoad":true},` +
			`{"name":"read_mail","description":"Read mail.","inputSchema":"{\"type\":\"object\"}","readOnly":true}]}`))
	})
	mux.HandleFunc("POST /v1/bots/juno/tools/call", func(w http.ResponseWriter, r *http.Request) {
		var in localapi.ToolCallRequest
		_ = json.NewDecoder(r.Body).Decode(&in)
		mu.Lock()
		calls = append(calls, in)
		mu.Unlock()
		if in.Name == "gone" {
			w.Header().Set("Content-Type", "application/problem+json")
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"code":"BOTTURN_011","title":"No turn of this bot is running with Oppenheimer's tools"}`))
			return
		}
		_, _ = w.Write([]byte(`{"type":"bot.tool.result","commandId":"c","requestId":"r","text":"Reacted.","images":[{"data":"aGk=","mimeType":"image/png"}],"isError":false}`))
	})
	server := &http.Server{Handler: mux} //nolint:gosec // a test server on a private socket
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(func() { _ = server.Close() })

	requests := strings.Join([]string{
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}`,
		`{"jsonrpc":"2.0","id":2,"method":"tools/list"}`,
		`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"react","arguments":{"emoji":"👍"},"_meta":{"claudecode/toolUseId":"toolu_9"}}}`,
		`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"gone"}}`,
	}, "\n") + "\n"
	var out bytes.Buffer
	if err := BotMCP(context.Background(), strings.NewReader(requests), &out, Delegation{Socket: socket}, "juno", "test"); err != nil {
		t.Fatal(err)
	}

	type answer struct {
		ID     int `json:"id"`
		Result struct {
			Instructions string `json:"instructions"`
			Tools        []struct {
				Name        string          `json:"name"`
				InputSchema json.RawMessage `json:"inputSchema"`
				Annotations map[string]bool `json:"annotations"`
				Meta        map[string]bool `json:"_meta"`
			} `json:"tools"`
			Content []struct {
				Type, Text, Data, MimeType string
			} `json:"content"`
			IsError bool `json:"isError"`
		} `json:"result"`
	}
	answers := map[int]answer{}
	for _, line := range strings.Split(strings.TrimSpace(out.String()), "\n") {
		var a answer
		if err := json.Unmarshal([]byte(line), &a); err != nil {
			t.Fatalf("not JSON-RPC: %q", line)
		}
		answers[a.ID] = a
	}
	if answers[1].Result.Instructions != botToolsInstructions {
		t.Fatalf("initialize = %+v, want the bot's instructions", answers[1].Result)
	}
	tools := answers[2].Result.Tools
	if len(tools) != 2 || tools[0].Name != "react" || !strings.Contains(string(tools[0].InputSchema), `"emoji"`) {
		t.Fatalf("tools = %+v", tools)
	}
	if !tools[0].Meta["anthropic/alwaysLoad"] || tools[1].Meta["anthropic/alwaysLoad"] || !tools[1].Annotations["readOnlyHint"] {
		t.Fatalf("tools' marks = %+v", tools)
	}
	reacted := answers[3].Result
	if reacted.IsError || len(reacted.Content) != 2 || reacted.Content[0].Text != "Reacted." || reacted.Content[1].Type != "image" || reacted.Content[1].Data != "aGk=" {
		t.Fatalf("react = %+v", reacted)
	}
	var first localapi.ToolCallRequest
	mu.Lock()
	for _, call := range calls {
		if call.Name == "react" {
			first = call
		}
	}
	mu.Unlock()
	if first.Arguments != `{"emoji":"👍"}` || first.ToolUseID != "toolu_9" {
		t.Fatalf("the call reached the daemon as %+v", first)
	}
	if gone := answers[4].Result; !gone.IsError || !strings.Contains(gone.Content[0].Text, "No turn of this bot") {
		t.Fatalf("a call with no turn = %+v", gone)
	}
}
