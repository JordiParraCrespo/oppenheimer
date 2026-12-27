package chat

import (
	"regexp"
	"strings"
)

// ToolUse is one `tool_use` a coding agent's call becomes, under the name the
// chat draws it by.
type ToolUse struct {
	Name  string
	Input map[string]any
}

var patchFile = regexp.MustCompile(`^\*\*\* (Add|Update|Delete) File: (.+)$`)

// PatchUses is a patch in the format Codex set and others took up
// (`*** Begin Patch`), as one call per file: what it removed and added, for the
// chat's line counts.
func PatchUses(patch string) []ToolUse {
	type file struct {
		op, path       string
		added, removed []string
	}
	var files []*file
	var current *file
	for _, line := range strings.Split(patch, "\n") {
		if match := patchFile.FindStringSubmatch(line); match != nil {
			current = &file{op: match[1], path: strings.TrimSpace(match[2])}
			files = append(files, current)
			continue
		}
		if current == nil || strings.HasPrefix(line, "***") {
			continue
		}
		switch {
		case strings.HasPrefix(line, "+"):
			current.added = append(current.added, line[1:])
		case strings.HasPrefix(line, "-"):
			current.removed = append(current.removed, line[1:])
		}
	}
	uses := make([]ToolUse, 0, len(files))
	for _, f := range files {
		switch f.op {
		case "Add":
			uses = append(uses, ToolUse{Name: "Write", Input: map[string]any{"file_path": f.path, "content": strings.Join(f.added, "\n")}})
		case "Update":
			uses = append(uses, ToolUse{Name: "Edit", Input: map[string]any{
				"file_path": f.path, "old_string": strings.Join(f.removed, "\n"), "new_string": strings.Join(f.added, "\n"),
			}})
		default:
			uses = append(uses, ToolUse{Name: "Delete", Input: map[string]any{"file_path": f.path}})
		}
	}
	return uses
}
