package parts

import "time"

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

// tool is a call's tool and input as the chat reads them: a tool it
// knows by its name there and its fields renamed, any other as it came.
func tool(name string, input any) (string, any) {
	known, ok := toolNames[name]
	if !ok {
		return name, input
	}
	return known, renameFields(input)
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
