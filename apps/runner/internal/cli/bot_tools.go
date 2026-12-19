package cli

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"

	"github.com/jordiparracrespo/oppenheimer/packages/go/httpx"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// A bot's Oppenheimer tools on the local socket: `runner mcp --bot <home>`,
// which Claude Code starts for a turn that has them, lists and calls them
// here, and the daemon carries each one to the control plane on the turn's
// own command (host/adapters/linkhandler/bot_tools.go).

// toolCallRequest is one call, its arguments as the model wrote them.
type toolCallRequest struct {
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
	ToolUseID string `json:"toolUseId,omitempty"`
}

// botToolRoutes mounts the tools' routes on the local socket.
func (a *App) botToolRoutes(router *httpx.Router) {
	router.HandleFunc("POST /v1/bots/{home}/tools/list", func(w http.ResponseWriter, r *http.Request) error {
		tools, err := a.BotTools.List(r.Context(), r.PathValue("home"))
		if err != nil {
			return err
		}
		if tools == nil {
			tools = []link.BotToolListedTools{}
		}
		return httpx.WriteJSON(w, http.StatusOK, map[string]any{"tools": tools})
	})
	router.HandleFunc("POST /v1/bots/{home}/tools/call", func(w http.ResponseWriter, r *http.Request) error {
		var in toolCallRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		result, err := a.BotTools.Call(r.Context(), r.PathValue("home"), in.Name, in.Arguments, in.ToolUseID)
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, result)
	})
}

// botToolsInstructions is what `runner mcp --bot` tells the model of itself.
const botToolsInstructions = "Oppenheimer's tools for this turn, the same ones you have when you answer in Oppenheimer's chat. " +
	"They run in Oppenheimer, not on this computer; your files, memory and skills are in your folder."

// botTools are the running turn's tools of the bot whose home it names,
// asked of the daemon, which asks the control plane.
type botTools struct {
	d    Delegation
	home string
}

func (botTools) instructions() string { return botToolsInstructions }

func (botTools) listWaits() bool { return true }

// list lists the turn's tools as MCP's tools/list has them.
func (t botTools) list(ctx context.Context) ([]map[string]any, error) {
	var out struct {
		Tools []link.BotToolListedTools `json:"tools"`
	}
	if err := t.d.call(ctx, http.MethodPost, t.path("list"), struct{}{}, &out); err != nil {
		return nil, err
	}
	tools := make([]map[string]any, 0, len(out.Tools))
	for _, tool := range out.Tools {
		schema := json.RawMessage(tool.InputSchema)
		if !json.Valid(schema) {
			schema = json.RawMessage(`{"type":"object"}`)
		}
		entry := map[string]any{"name": tool.Name, "description": tool.Description, "inputSchema": schema}
		if tool.ReadOnly {
			entry["annotations"] = map[string]any{"readOnlyHint": true}
		}
		if tool.AlwaysLoad {
			// Claude Code keeps a tool marked so in the model's context
			// rather than behind its tool search.
			entry["_meta"] = map[string]any{"anthropic/alwaysLoad": true}
		}
		tools = append(tools, entry)
	}
	return tools, nil
}

// call runs one of the turn's tools and answers MCP's tools/call result.
func (t botTools) call(ctx context.Context, params json.RawMessage) (map[string]any, error) {
	var call struct {
		Name      string          `json:"name"`
		Arguments json.RawMessage `json:"arguments"`
		Meta      struct {
			ToolUseID string `json:"claudecode/toolUseId"`
		} `json:"_meta"`
	}
	if err := json.Unmarshal(params, &call); err != nil {
		return nil, err
	}
	arguments := string(call.Arguments)
	if len(call.Arguments) == 0 || string(call.Arguments) == "null" {
		arguments = "{}"
	}
	var result link.BotToolResult
	err := t.d.call(ctx, http.MethodPost, t.path("call"),
		toolCallRequest{Name: call.Name, Arguments: arguments, ToolUseID: call.Meta.ToolUseID}, &result)
	if err != nil {
		// The model reads why: a refusal is the tool's answer, not a failed request.
		return map[string]any{"content": []map[string]any{{"type": "text", "text": err.Error()}}, "isError": true}, nil //nolint:nilerr // the refusal is the result
	}
	content := []map[string]any{{"type": "text", "text": result.Text}}
	for _, image := range result.Images {
		content = append(content, map[string]any{"type": "image", "data": image.Data, "mimeType": image.MimeType})
	}
	return map[string]any{"content": content, "isError": result.IsError}, nil
}

func (t botTools) path(rest string) string {
	return "/v1/bots/" + url.PathEscape(t.home) + "/tools/" + rest
}
