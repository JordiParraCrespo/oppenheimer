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
		var edits []any
		if chunks, ok := args["ReplacementChunks"].([]any); ok {
			for _, raw := range chunks {
				if chunk, ok := raw.(map[string]any); ok {
					edits = append(edits, map[string]any{
						"old_string": chunk["TargetContent"],
						"new_string": chunk["ReplacementContent"],
					})
				}
			}
		}
		return "MultiEdit", map[string]any{"file_path": args["TargetFile"], "edits": edits}
	case "grep_search":
		return "Grep", map[string]any{"pattern": args["Query"], "path": args["SearchPath"]}
	case "find_by_name":
		return "Glob", map[string]any{"pattern": args["Pattern"], "path": args["SearchDirectory"]}
	case "list_dir":
		return "LS", map[string]any{"path": args["DirectoryPath"]}
	case "search_web":
		return "WebSearch", map[string]any{"query": args["query"]}
	case "read_url_content":
		return "WebFetch", map[string]any{"url": args["Url"]}
	case "update_steps":
		return "TodoWrite", map[string]any{"todos": todosOf(args["steps"])}
	case "invoke_subagent":
		return "Task", map[string]any{
			"subagent_type": args["TypeName"],
			"description":   args["Role"],
			"prompt":        args["Prompt"],
		}
	}
	if name == "" {
		name = "tool"
	}
	return name, args
}

// todosOf maps Antigravity's `update_steps` items (`{title, status}` with
// `done`) to the `TodoWrite` shape (`{content, status}` with `completed`).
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
		case "done", "completed":
			status = "completed"
		}
		todos = append(todos, map[string]any{"content": title, "status": status})
	}
	return todos
}
