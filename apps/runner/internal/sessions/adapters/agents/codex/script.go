package codex

import (
	"encoding/json"
	"maps"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// Codex's newest models (GPT-6.1, seen on Codex 0.180) call one tool, `exec`,
// with a JavaScript program that runs the others (`tools.exec_command(…)`,
// `tools.apply_patch(…)`). Between the call and its output the rollout has an
// `item_completed` for each command it ran and each patch it applied, which
// is what the chat draws. The program itself is drawn only when it ran
// neither, or when it failed.

const scriptTool = "exec"

// nestedPrefix starts the id of what a script ran. A command the model called
// for itself completes as an item too, under its call's id, and is drawn from
// the call.
const nestedPrefix = "exec-"

// script is one `exec` call: still running, or ended before its command did.
type script struct {
	id, at, callID, input string
	// started and ended are when, in milliseconds; ended is 0 while it runs.
	started, ended int64
	// command is the script's one command, drawn when the script starts so a
	// long one is seen running; "" when that cannot be told.
	command string
	// open is whether that command is drawn and has not ended.
	open bool
	// ran is whether anything the script ran has been drawn.
	ran bool
}

// completedItem is what an `item_completed` finished: a message, a command
// or a change to files.
type completedItem struct {
	ID      string     `json:"id"`
	Type    string     `json:"type"`
	Content []textPart `json:"content"`
	Status  string     `json:"status"`
	// Of a `CommandExecution`.
	Command []string `json:"command"`
	Output  string   `json:"aggregated_output"`
	// Of a `FileChange`, by path.
	Changes map[string]fileChange `json:"changes"`
	Stdout  string                `json:"stdout"`
	Stderr  string                `json:"stderr"`
}

type fileChange struct {
	Type    string `json:"type"`
	Content string `json:"content"`
	Diff    string `json:"unified_diff"`
}

// typed is whether the item is a message the person typed.
func (i *completedItem) typed() bool { return i != nil && i.Type == "UserMessage" }

// began is whether the script started a command that began at at (0 when
// the rollout does not say): the same command may still run from an earlier
// script, and the rollout does not say which script ran it.
func (s *script) began(at int64) bool {
	return at == 0 || s.started <= at && (s.ended == 0 || at <= s.ended)
}

// script is the running script callID started; nil for any other call.
func (c *chatReader) script(callID string) *script {
	for _, s := range c.scripts {
		if s.callID == callID && s.ended == 0 {
			return s
		}
	}
	return nil
}

func (c *chatReader) startScript(id, at, callID, input string) [][]byte {
	if callID == "" {
		callID = id
	}
	s := &script{id: id, at: at, callID: callID, input: input, started: millis(at), command: onlyCommand(input)}
	c.scripts = append(c.scripts, s)
	if s.command == "" {
		return nil
	}
	s.open, s.ran = true, true
	return c.call(id, at, callID, "exec_command", map[string]any{"cmd": s.command})
}

// ran is a command a script ran or a patch it applied, with its result.
func (c *chatReader) ran(id, at string, began int64, item *completedItem) [][]byte {
	if item == nil || !strings.HasPrefix(item.ID, nestedPrefix) {
		return nil
	}
	failed := item.Status != "completed"
	switch item.Type {
	case "CommandExecution":
		command := commandText(item.Command)
		// The latest first: of two running at once, the later one began it.
		for _, s := range slices.Backward(c.scripts) {
			if !s.open || s.command != command || !s.began(began) {
				continue
			}
			s.open = false
			if s.ended == 0 {
				return c.result(at, s.callID, item.Output, failed)
			}
			// The chat has what it had printed when its script ended; this replaces it.
			c.scripts = without(c.scripts, s)
			return c.resultAs(s.callID+":end", at, s.callID, item.Output, failed)
		}
		return c.nested(id, at, began, item.ID, toolUses("exec_command", map[string]any{"cmd": command}), item.Output, failed)
	case "FileChange":
		output := item.Stdout
		if failed && item.Stderr != "" {
			output = item.Stderr
		}
		if uses := chat.PatchUses(patchOf(item.Changes)); len(uses) > 0 {
			return c.nested(id, at, began, item.ID, uses, output, failed)
		}
	}
	return nil
}

func (c *chatReader) nested(id, at string, began int64, callID string, uses []chat.ToolUse, output string, failed bool) [][]byte {
	// With several that may have, the rollout does not say which ran it, and
	// each is drawn too rather than one's output lost.
	var running []*script
	for _, s := range c.scripts {
		if s.ended == 0 && s.began(began) {
			running = append(running, s)
		}
	}
	if len(running) == 1 {
		running[0].ran = true
	}
	return append(c.use(id, at, callID, uses), c.result(at, callID, output, failed)...)
}

func (c *chatReader) endScript(at string, s *script, output string, failed bool) [][]byte {
	if s.open {
		// Stopped, or still running after its script: kept for its own end.
		s.ended = max(millis(at), 1)
		return c.result(at, s.callID, output, failed)
	}
	c.scripts = without(c.scripts, s)
	if s.ran && !failed {
		return nil
	}
	callID := s.callID + "#script"
	return append(c.call(callID, s.at, callID, scriptTool, map[string]any{"input": s.input}), c.result(at, callID, output, failed)...)
}

func without(scripts []*script, gone *script) []*script {
	return slices.DeleteFunc(scripts, func(s *script) bool { return s == gone })
}

// millis is a rollout line's time in milliseconds; 0 when it has none.
func millis(at string) int64 {
	t, err := time.Parse(time.RFC3339Nano, at)
	if err != nil {
		return 0
	}
	return t.UnixMilli()
}

var (
	scriptCalls = regexp.MustCompile(`\btools\s*[.\[]`)
	// At the start of an unindented statement, so not in a comment, a branch
	// or a loop, which may not run it.
	scriptCommand = regexp.MustCompile(`(?m)^(?:(?:const|let|var) [^=;\n]+= *)?(?:text\()?\(*(?:await )?tools\.exec_command\(\s*\{[^{}]*?\b"?cmd"?\s*:\s*("(?:[^"\\]|\\.)*")\s*[,}]`)
)

// onlyCommand is the command of a script that calls one tool, always, with a
// command written out in it; "" for any other.
func onlyCommand(input string) string {
	if len(scriptCalls.FindAllStringIndex(input, 2)) != 1 {
		return ""
	}
	match := scriptCommand.FindStringSubmatch(input)
	var command string
	if match == nil || json.Unmarshal([]byte(match[1]), &command) != nil {
		return ""
	}
	return command
}

// patchOf is a change to files as the patch that makes it.
func patchOf(changes map[string]fileChange) string {
	var patch strings.Builder
	for _, path := range slices.Sorted(maps.Keys(changes)) {
		switch change := changes[path]; change.Type {
		case "add":
			patch.WriteString("*** Add File: " + path + "\n")
			for _, line := range strings.Split(strings.TrimSuffix(change.Content, "\n"), "\n") {
				patch.WriteString("+" + line + "\n")
			}
		case "delete":
			patch.WriteString("*** Delete File: " + path + "\n")
		default:
			patch.WriteString("*** Update File: " + path + "\n" + change.Diff + "\n")
		}
	}
	return patch.String()
}

// scriptOutput is what a script printed, and whether it failed. Codex puts a
// part of its own first: `Script completed` or `Script failed`, and the time.
func scriptOutput(items []textPart) (string, bool) {
	failed := false
	if len(items) > 0 && strings.HasPrefix(items[0].Text, "Script ") && strings.Contains(items[0].Text, "\nWall time ") {
		failed = strings.HasPrefix(items[0].Text, "Script failed")
		items = items[1:]
	}
	return joinText(items), failed
}
