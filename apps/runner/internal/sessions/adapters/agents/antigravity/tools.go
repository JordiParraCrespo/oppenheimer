package antigravity

import (
	"strings"
)

// toolUse maps Antigravity's tool names and argument shapes onto the tool names
// the console renders natively (`packages/frontend/consumer/src/modules/chat/chat-tools.ts`).
func toolUse(name string, args map[string]any) (string, map[string]any) {
	if args == nil {
		args = map[string]any{}
	}
	switch name {
	case "run_command":
		return "Bash", map[string]any{
			"command":     args["CommandLine"],
			"description": args["toolSummary"],
		}
	case "read_file":
		return "Read", map[string]any{"file_path": args["Path"]}
	case "view_file":
		return "Read", map[string]any{"file_path": args["AbsolutePath"]}
	case "write_file":
		return "Write", map[string]any{"file_path": args["Path"], "content": args["Content"]}
	case "write_to_file":
		return "Write", map[string]any{"file_path": args["TargetFile"], "content": args["CodeContent"]}
	case "edit_file":
		if edits, ok := args["Edits"].([]any); ok && len(edits) > 0 {
			return "MultiEdit", map[string]any{"file_path": args["Path"], "edits": editsOf(edits, "Target", "Replacement")}
		}
		return "Edit", map[string]any{
			"file_path":  args["Path"],
			"old_string": args["Target"],
			"new_string": args["Replacement"],
		}
	case "replace_file_content":
		return "Edit", map[string]any{
			"file_path":  args["TargetFile"],
			"old_string": args["TargetContent"],
			"new_string": args["ReplacementContent"],
		}
	case "multi_replace_file_content":
		chunks, _ := args["ReplacementChunks"].([]any)
		return "MultiEdit", map[string]any{"file_path": args["TargetFile"], "edits": editsOf(chunks, "TargetContent", "ReplacementContent")}
	case "grep_search":
		return "Grep", map[string]any{"pattern": args["Query"], "path": args["SearchPath"]}
	case "find_by_name":
		return "Glob", map[string]any{"pattern": args["Pattern"], "path": args["SearchDirectory"]}
	case "list_dir":
		return "LS", map[string]any{"path": args["DirectoryPath"]}
	case "search_web":
		return "WebSearch", map[string]any{"query": args["query"]}
	case "google_search":
		return "WebSearch", map[string]any{"query": firstOrJoin(args["queries"], ", ")}
	case "read_url_content":
		return "WebFetch", map[string]any{"url": args["Url"]}
	case "browse", "google:browse":
		return "WebFetch", map[string]any{"url": firstString(args["urls"])}
	case "manage_task":
		switch action, _ := args["Action"].(string); action {
		case "kill":
			return "KillShell", map[string]any{"shell_id": args["TaskId"]}
		case "status", "send_input":
			return "BashOutput", map[string]any{"bash_id": args["TaskId"]}
		}
	case "update_steps":
		return "TodoWrite", map[string]any{"todos": todosOf(args["steps"])}
	case questionTool:
		return questionUse(args)
	case "invoke_subagent":
		sub := args
		if batch := subagentBatch(args); len(batch) > 0 {
			sub = batch[0]
		}
		return "Task", subagentInput(sub)
	case "send_message":
		return "send_message", map[string]any{
			"recipient": args["Recipient"],
			"message":   args["Message"],
		}
	}
	if name == "" {
		name = "tool"
	}
	return name, args
}

func subagentBatch(args map[string]any) []map[string]any {
	list, ok := args["Subagents"].([]any)
	if !ok || len(list) == 0 {
		return nil
	}
	out := make([]map[string]any, 0, len(list))
	for _, raw := range list {
		if item, ok := raw.(map[string]any); ok {
			out = append(out, item)
		}
	}
	return out
}

func subagentInput(sub map[string]any) map[string]any {
	return map[string]any{
		"subagent_type": sub["TypeName"],
		"description":   sub["Role"],
		"prompt":        sub["Prompt"],
	}
}

func firstString(raw any) string {
	items, ok := raw.([]any)
	if !ok {
		return ""
	}
	for _, item := range items {
		if s, ok := item.(string); ok && strings.TrimSpace(s) != "" {
			return s
		}
	}
	return ""
}

func firstOrJoin(raw any, sep string) string {
	items, ok := raw.([]any)
	if !ok {
		return ""
	}
	var out []string
	for _, item := range items {
		if s, ok := item.(string); ok && strings.TrimSpace(s) != "" {
			out = append(out, s)
		}
	}
	return strings.Join(out, sep)
}

// editsOf maps the changes one call makes to a file to `MultiEdit`'s, each
// change naming its text by from and to.
func editsOf(changes []any, from, to string) []any {
	var edits []any
	for _, raw := range changes {
		if change, ok := raw.(map[string]any); ok {
			edits = append(edits, map[string]any{"old_string": change[from], "new_string": change[to]})
		}
	}
	return edits
}

// todosOf maps Antigravity's `update_steps` items (`{title, status}` with
// `done` and `skipped`) to the `TodoWrite` shape (`{content, status}` with
// `completed`).
func todosOf(raw any) []any {
	items, ok := raw.([]any)
	if !ok {
		return nil
	}
	todos := make([]any, 0, len(items))
	for _, item := range items {
		row, ok := item.(map[string]any)
		if !ok {
			continue
		}
		title, _ := row["title"].(string)
		if strings.TrimSpace(title) == "" {
			continue
		}
		status := "pending"
		switch s, _ := row["status"].(string); s {
		case "in_progress":
			status = "in_progress"
		case "done", "completed", "skipped":
			status = "completed"
		}
		todos = append(todos, map[string]any{"content": title, "status": status})
	}
	return todos
}
