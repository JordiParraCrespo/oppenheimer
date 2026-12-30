package cli

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"sync"
	"time"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// MCP is `runner mcp`: the commands an agent types in its session
// (`runner sessions run|send|children|wait|report|notify|send-file|show|
// watch-pr|wake-in`) as the tools of an MCP server on stdin and stdout, which the
// runner registers with each agent it launches (sessions/domain/briefing.go).
// Each tool is the command: the same Delegation call, its printed answer the
// tool's text, a problem the daemon answers an error result. It serves
// until stdin closes and the calls it started have answered.
//
// The transport is MCP's stdio one, a JSON-RPC message per line. A call runs
// on its own goroutine, so a `wait` that takes minutes does not hold up a
// ping; one writer at a time keeps the lines whole.
func MCP(ctx context.Context, in io.Reader, out io.Writer, d Delegation, version string) error {
	server := &mcpServer{tools: sessionCommands{d: d}, version: version, out: out}
	return server.serve(ctx, in)
}

// BotMCP is `runner mcp --bot <home>`: Oppenheimer's tools for the running
// turn of the bot whose home it names, asked of the daemon (bot_tools.go)
// instead of the session commands.
func BotMCP(ctx context.Context, in io.Reader, out io.Writer, d Delegation, home, version string) error {
	server := &mcpServer{tools: botTools{d: d, home: home}, version: version, out: out}
	return server.serve(ctx, in)
}

// mcpToolSource is what one server offers: what it tells the model of
// itself, its tools, and a call to one of them as MCP's tools/call result.
type mcpToolSource interface {
	instructions() string
	list(ctx context.Context) ([]map[string]any, error)
	// listWaits is whether listing may take long enough to answer on its
	// own goroutine (a list the control plane answers).
	listWaits() bool
	call(ctx context.Context, params json.RawMessage) (map[string]any, error)
}

// waits is whether a method may take long enough to answer on its own goroutine.
func (s *mcpServer) waits(method string) bool {
	return method == "tools/call" || (method == "tools/list" && s.tools.listWaits())
}

func (s *mcpServer) serve(ctx context.Context, in io.Reader) error {
	var calls sync.WaitGroup
	lines := bufio.NewScanner(in)
	lines.Buffer(make([]byte, 0, 64<<10), 4<<20)
	for lines.Scan() {
		line := bytes.TrimSpace(lines.Bytes())
		if len(line) == 0 {
			continue
		}
		var req mcpRequest
		if err := json.Unmarshal(line, &req); err != nil {
			s.reply(nil, nil, &mcpError{Code: -32700, Message: "not JSON: " + err.Error()})
			continue
		}
		if s.waits(req.Method) && req.ID != nil {
			calls.Add(1)
			go func() {
				defer calls.Done()
				s.handle(ctx, req)
			}()
			continue
		}
		s.handle(ctx, req)
	}
	// A call still running finishes and answers: a client that wrote its
	// requests and closed stdin still reads them. One that is going away
	// stops the process, which cancels ctx.
	calls.Wait()
	return lines.Err()
}

type mcpRequest struct {
	ID     json.RawMessage `json:"id,omitempty"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params,omitempty"`
}

type mcpError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type mcpServer struct {
	tools   mcpToolSource
	version string
	mu      sync.Mutex
	out     io.Writer
}

// handle answers one request. A notification (no id) gets no answer, as
// JSON-RPC has it; the ones a client sends (initialized, cancelled) need
// nothing from this server.
func (s *mcpServer) handle(ctx context.Context, req mcpRequest) {
	if req.ID == nil {
		return
	}
	switch req.Method {
	case "initialize":
		var params struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(req.Params, &params)
		version := params.ProtocolVersion
		if version == "" {
			version = "2025-06-18"
		}
		s.reply(req.ID, map[string]any{
			"protocolVersion": version,
			"capabilities":    map[string]any{"tools": map[string]any{}},
			"serverInfo":      map[string]any{"name": "oppenheimer", "version": s.version},
			"instructions":    s.tools.instructions(),
		}, nil)
	case "ping":
		s.reply(req.ID, map[string]any{}, nil)
	case "tools/list":
		tools, err := s.tools.list(ctx)
		if err != nil {
			s.reply(req.ID, nil, &mcpError{Code: -32603, Message: err.Error()})
			return
		}
		s.reply(req.ID, map[string]any{"tools": tools}, nil)
	case "tools/call":
		result, err := s.tools.call(ctx, req.Params)
		if err != nil {
			s.reply(req.ID, nil, &mcpError{Code: -32602, Message: err.Error()})
			return
		}
		s.reply(req.ID, result, nil)
	default:
		s.reply(req.ID, nil, &mcpError{Code: -32601, Message: "no method " + req.Method})
	}
}

func (s *mcpServer) reply(id json.RawMessage, result any, failure *mcpError) {
	message := map[string]any{"jsonrpc": "2.0", "id": id}
	if id == nil {
		message["id"] = nil
	}
	if failure != nil {
		message["error"] = failure
	} else {
		message["result"] = result
	}
	encoded, err := json.Marshal(message)
	if err != nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	_, _ = s.out.Write(append(encoded, '\n'))
}

// DefaultChildAgent is the agent a child session runs when none is named,
// by `runner sessions run` and by start_session alike.
const DefaultChildAgent = "claude"

// AgentChoices is the agents an --agent flag or tool argument takes, as
// "a, b or c", from the runner's own table so a usage line cannot offer an
// agent the runner would refuse. withTask leaves out an agent no first task
// reaches.
func AgentChoices(withTask bool) string {
	names := sessionsdomain.AgentNames(withTask)
	if len(names) < 2 {
		return strings.Join(names, "")
	}
	return strings.Join(names[:len(names)-1], ", ") + " or " + names[len(names)-1]
}

// mcpArgs is every tool's arguments; each tool reads its own.
type mcpArgs struct {
	Task           string          `json:"task"`
	Agent          string          `json:"agent"`
	Name           string          `json:"name"`
	Repo           string          `json:"repo"`
	Base           string          `json:"base"`
	Here           bool            `json:"here"`
	OutliveParent  bool            `json:"outlive_parent"`
	Keep           bool            `json:"keep"`
	ID             string          `json:"id"`
	IDs            []string        `json:"ids"`
	Message        string          `json:"message"`
	TimeoutMinutes int             `json:"timeout_minutes"`
	Path           string          `json:"path"`
	Caption        string          `json:"caption"`
	Number         int             `json:"number"`
	Off            bool            `json:"off"`
	Delay          string          `json:"delay"`
	Title          string          `json:"title"`
	Subtitle       string          `json:"subtitle"`
	Blocks         json.RawMessage `json:"blocks"`
}

// sessionCommands are the session commands (mcpTools), run through the
// session's Delegation.
type sessionCommands struct{ d Delegation }

func (sessionCommands) instructions() string { return mcpInstructions }

func (sessionCommands) listWaits() bool { return false }

func (sessionCommands) list(context.Context) ([]map[string]any, error) { return toolList(), nil }

// call runs the named command; what it printed, and its failure after,
// is the result's text.
func (t sessionCommands) call(ctx context.Context, params json.RawMessage) (map[string]any, error) {
	var call struct {
		Name      string          `json:"name"`
		Arguments json.RawMessage `json:"arguments"`
	}
	if err := json.Unmarshal(params, &call); err != nil {
		return nil, err
	}
	text, err := t.run(ctx, call.Name, call.Arguments)
	if err != nil {
		text = strings.TrimSpace(text + "\n" + err.Error())
	}
	return map[string]any{
		"content": []map[string]any{{"type": "text", "text": text}},
		"isError": err != nil,
	}, nil
}

// run runs one tool as its command, returning what the command prints.
func (t sessionCommands) run(ctx context.Context, name string, raw json.RawMessage) (string, error) {
	tool, ok := toolNamed(name)
	if !ok {
		return "", fmt.Errorf("no tool %q", name)
	}
	if len(raw) == 0 {
		raw = json.RawMessage("{}")
	}
	var given map[string]any
	var args mcpArgs
	if err := json.Unmarshal(raw, &given); err != nil {
		return "", fmt.Errorf("arguments: %w", err)
	}
	if err := json.Unmarshal(raw, &args); err != nil {
		return "", fmt.Errorf("arguments: %w", err)
	}
	var missing []string
	for _, field := range tool.required {
		if value, set := given[field]; !set || value == nil || value == "" || value == float64(0) {
			missing = append(missing, field)
		}
	}
	if len(missing) > 0 {
		return "", fmt.Errorf("%s needs %s", name, strings.Join(missing, " and "))
	}
	var out bytes.Buffer
	d := t.d
	d.Out = &out
	err := tool.run(ctx, d, args)
	return strings.TrimSpace(out.String()), err
}

const mcpInstructions = "Tools for the Oppenheimer session this agent runs in: start other agents as sessions " +
	"of your own and hear back from them, tell the person, show them a file or a visual, and be woken later or by a " +
	"pull request. They are the `runner sessions` commands; `runner --skill` is the full manual. When your answer " +
	"reports figures (sizes, timings, counts, coverage, before and after, one set against another, a trend, " +
	"progress), call show_visual with them without being asked, and keep your reply to what they mean, rather " +
	"than writing the figures as a Markdown table: the person watches the session's chat, where it reads faster."

// mcpTool is one tool: what tools/list says of it and what tools/call runs,
// so the two cannot disagree. Its required fields are checked before run is
// called, from the same list the schema publishes.
type mcpTool struct {
	name        string
	description string
	properties  map[string]any
	required    []string
	run         func(ctx context.Context, d Delegation, args mcpArgs) error
}

// mcpTools are the session commands, described for the agent that will
// choose one; each runs the command's Delegation call.
var mcpTools = []mcpTool{
	{
		name: "start_session",
		description: "Start another agent as a child session of this one, with a task. " +
			"By default it gets a worktree of its own, on a branch of its own cut from this session's HEAD: commit what it " +
			"should start from first, because uncommitted changes stay here. With here, it runs in this session's folder, " +
			"on the same files: give it work that does not collide with yours. Answers the child's id.",
		properties: map[string]any{
			"task":           mcpString("The child's first message."),
			"agent":          mcpString("One of " + AgentChoices(true) + "; " + DefaultChildAgent + " by default."),
			"name":           mcpString("A name for the child."),
			"repo":           mcpString("owner/name: the child's worktree is of this repository, cut from base (default: this session's own, cut from its HEAD)."),
			"base":           mcpString("Cut the child's worktree from this branch on origin instead of from this session's HEAD."),
			"here":           mcpBool("Run the child in this session's own folder, on the same files, instead of a worktree of its own."),
			"outlive_parent": mcpBool("Keep the child running when this session ends."),
			"keep":           mcpBool("Bring the child back on its own after the host reboots."),
		},
		required: []string{"task"},
		run: func(ctx context.Context, d Delegation, a mcpArgs) error {
			agent := a.Agent
			if agent == "" {
				agent = DefaultChildAgent
			}
			return d.Run(ctx, ChildOptions{
				Agent: agent, Name: a.Name, Repo: a.Repo, Base: a.Base, Here: a.Here, OutliveParent: a.OutliveParent, Keep: a.Keep,
			}, a.Task)
		},
	},
	{
		name:        "send_to_session",
		description: "Type a message into a child session's agent and submit it.",
		properties: map[string]any{
			"id":      mcpString("The session's id."),
			"message": mcpString("What to send."),
		},
		required: []string{"id", "message"},
		run:      func(ctx context.Context, d Delegation, a mcpArgs) error { return d.Send(ctx, a.ID, a.Message) },
	},
	{
		name:        "list_children",
		description: "List this session's children: their state and what they last said.",
		properties:  map[string]any{},
		run:         func(ctx context.Context, d Delegation, _ mcpArgs) error { return d.Children(ctx, "") },
	},
	{
		name:        "wait_for_children",
		description: "Wait until the children have finished, are blocked, or ended. They keep running past the timeout.",
		properties: map[string]any{
			"ids":             map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "description": "Only these children (default: all)."},
			"timeout_minutes": map[string]any{"type": "integer", "description": "How long to wait (default 10, at most 30)."},
		},
		run: func(ctx context.Context, d Delegation, a mcpArgs) error {
			timeout := 10 * time.Minute
			if a.TimeoutMinutes > 0 {
				timeout = min(time.Duration(a.TimeoutMinutes)*time.Minute, sessionsdomain.LongestToolCall)
			}
			return d.Wait(ctx, "", a.IDs, timeout)
		},
	},
	{
		name:        "report_to_parent",
		description: "As a child, tell the session that started you what you found or did.",
		properties:  map[string]any{"message": mcpString("The report.")},
		required:    []string{"message"},
		run:         func(ctx context.Context, d Delegation, a mcpArgs) error { return d.Report(ctx, a.Message) },
	},
	{
		name:        "notify",
		description: "Put a line in the person's Inbox in the console, for something they should know or act on.",
		properties:  map[string]any{"message": mcpString("The line.")},
		required:    []string{"message"},
		run:         func(ctx context.Context, d Delegation, a mcpArgs) error { return d.Notify(ctx, a.Message) },
	},
	{
		name:        "send_file",
		description: "Show the person a file in this session's chat: an image as a picture, a small text file as its text.",
		properties: map[string]any{
			"path":    mcpString("The file, absolute or relative to where you run."),
			"caption": mcpString("A line about the file."),
		},
		required: []string{"path"},
		run:      func(ctx context.Context, d Delegation, a mcpArgs) error { return d.SendFile(ctx, a.Path, a.Caption) },
	},
	{
		name: "show_visual",
		description: "Show the person a visual in this session's chat, drawn by the console with its own charts, " +
			"light and dark: figures, a chart, a table, a checklist. Use it, without being asked, whenever your answer " +
			"has numbers to compare, a trend, a breakdown or progress: there it reads faster than words or a table of " +
			"figures. Words for one or two numbers; a plain Markdown table when they ask for a table. Never make up " +
			"data. Each block is an object with a `type`: markdown {text}; metrics {items: [{label, value, delta?, " +
			"good?: up|down, hint?}]}, value a number or short text, delta a number in the value's units, never text; " +
			"bar, line, area {title?, labels, series: [{label, " +
			"values}]}, one value per label and none under zero, up to 5 series; ring {title?, total?, segments: [{label, value}]}; " +
			"ranking {title?, items: [{label, value, detail?}]}; table {title?, columns: [{label, align?}], rows: " +
			"[[cell, …]]}; checklist {title?, items: [{text, done, note?}]}; progress {title?, items: [{label, " +
			"value, target?}]}; record {title?, status?: {label, tone?}, fields: [{label, value}]}; callout {tone?: " +
			"neutral|info|success|warning|danger, title?, text}; links {title?, items: [{label, url, description?}]}; " +
			"html {title?, html}, a fragment with inline style and script for what no other block draws, run sandboxed " +
			"with the network closed. " +
			"A numeric block takes format {prefix?, suffix?, decimals?, compact?} on the block itself, beside its " +
			"items or series, never on an item; a table takes it per column. Up to 24 blocks; `runner --skill` has " +
			"an example.",
		properties: map[string]any{
			"title":    mcpString("What it shows, in a few words."),
			"subtitle": mcpString("The period, the source or the scope."),
			"blocks": map[string]any{
				"type": "array", "description": "The blocks, in order.",
				"items": map[string]any{"type": "object"},
			},
		},
		required: []string{"title", "blocks"},
		run: func(ctx context.Context, d Delegation, a mcpArgs) error {
			spec, err := json.Marshal(map[string]any{"title": a.Title, "subtitle": a.Subtitle, "blocks": a.Blocks})
			if err != nil {
				return err
			}
			if a.Subtitle == "" {
				spec, _ = json.Marshal(map[string]any{"title": a.Title, "blocks": a.Blocks})
			}
			return d.showVisual(ctx, spec)
		},
	},
	{
		name:        "watch_pull_request",
		description: "Be woken when your pull request's checks finish, someone reviews or comments, or it merges. End your turn after.",
		properties: map[string]any{
			"number": map[string]any{"type": "integer", "description": "The pull request's number."},
			"repo":   mcpString("owner/name (default: this session's first checkout)."),
			"off":    mcpBool("Stop watching it."),
		},
		required: []string{"number"},
		run: func(ctx context.Context, d Delegation, a mcpArgs) error {
			return d.WatchPull(ctx, a.Repo, a.Number, !a.Off)
		},
	},
	{
		name:        "wake_in",
		description: "Be woken later with a message to yourself. End your turn after.",
		properties: map[string]any{
			"delay":   mcpString("30m, 2h, 1d and the like."),
			"message": mcpString("What to tell yourself then."),
		},
		required: []string{"delay", "message"},
		run: func(ctx context.Context, d Delegation, a mcpArgs) error {
			delay, err := ParseWakeDelay(a.Delay)
			if err != nil {
				return err
			}
			return d.WakeIn(ctx, delay, a.Message)
		},
	},
}

func toolNamed(name string) (mcpTool, bool) {
	for _, tool := range mcpTools {
		if tool.name == name {
			return tool, true
		}
	}
	return mcpTool{}, false
}

// toolList is tools/list's answer, read off mcpTools.
func toolList() []map[string]any {
	list := make([]map[string]any, 0, len(mcpTools))
	for _, tool := range mcpTools {
		schema := map[string]any{"type": "object", "properties": tool.properties}
		if len(tool.required) > 0 {
			schema["required"] = tool.required
		}
		list = append(list, map[string]any{"name": tool.name, "description": tool.description, "inputSchema": schema})
	}
	return list
}

func mcpString(description string) map[string]any {
	return map[string]any{"type": "string", "description": description}
}

func mcpBool(description string) map[string]any {
	return map[string]any{"type": "boolean", "description": description}
}
