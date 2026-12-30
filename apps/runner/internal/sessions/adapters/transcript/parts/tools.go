package parts

import (
	"strconv"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// How a conversation is made to read as the transcript the chat
// already draws (`agents/claude/entries.go`): its times, and its tools and their
// fields under the names the chat knows them by.

// stamp is a time a store keeps in Unix milliseconds as the chat
// reads one; "" for none.
func stamp(ms int64) string {
	if ms <= 0 {
		return ""
	}
	return time.UnixMilli(ms).UTC().Format(time.RFC3339Nano)
}

// toolNames are the tools by the names the chat knows them by.
var toolNames = map[string]string{
	"bash":      "Bash",
	"read":      "Read",
	"edit":      "Edit",
	"multiedit": "MultiEdit",
	"write":     "Write",
	"glob":      "Glob",
	"grep":      "Grep",
	"list":      "LS",
	"todowrite": "TodoWrite",
	"webfetch":  "WebFetch",
	"websearch": "WebSearch",
	"task":      "Task",
}

// fieldNames are the input fields the parts spell their own way, by the
// names the chat reads.
var fieldNames = map[string]string{
	"filePath":   "file_path",
	"oldString":  "old_string",
	"newString":  "new_string",
	"replaceAll": "replace_all",
}

// use is one call as the chat draws it.
type use struct {
	name  string
	input any
}

// toolUses is a call as the chat reads it: a tool it knows by its name there
// and its fields renamed, a skill by the skill it loads, a patch as an edit
// per file it changes, any other as it came.
func toolUses(name string, input any) []use {
	fields, _ := input.(map[string]any)
	switch name {
	case "skill":
		return []use{{"Skill", map[string]any{"skill": fields["name"]}}}
	case "apply_patch":
		patch, _ := fields["patchText"].(string)
		var uses []use
		for _, file := range chat.PatchUses(patch) {
			uses = append(uses, use{file.Name, file.Input})
		}
		if len(uses) > 0 {
			return uses
		}
	}
	if known, ok := toolNames[name]; ok {
		return []use{{known, renameFields(input)}}
	}
	return []use{{name, input}}
}

// useID is the id of the nth use a call became, from the call's own id, which
// the first keeps.
func useID(call string, n int) string {
	if n == 0 {
		return call
	}
	return call + "#" + strconv.Itoa(n+1)
}

func renameFields(value any) any {
	switch v := value.(type) {
	case map[string]any:
		out := make(map[string]any, len(v))
		for key, item := range v {
			if renamed, ok := fieldNames[key]; ok {
				key = renamed
			}
			out[key] = renameFields(item)
		}
		return out
	case []any:
		for i, item := range v {
			v[i] = renameFields(item)
		}
		return v
	}
	return value
}
