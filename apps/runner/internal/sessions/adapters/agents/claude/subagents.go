package claude

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// Claude Code keeps each subagent's conversation beside the session's, in
// `<conversation>/subagents/agent-<id>.jsonl`, its lines marked
// `isSidechain` and carrying the agent's id, and what the subagent is in
// `agent-<id>.meta.json`: its kind (`agentType`), its task (`description`),
// the `Agent` call that started it (`toolUseId`, in the session's
// transcript or, for one a subagent started, in that subagent's), and
// whether it has finished. Read off Claude Code 2.1's own files; a
// subagent with no meta yet is left until it has one, since nothing else
// says which call it belongs to.

// agentFile is a subagent's conversation file; anything else in the
// folder (its meta, its prompt cache's record) is not.
var agentFile = regexp.MustCompile(`^agent-([0-9A-Za-z_-]{1,64})\.jsonl$`)

// subagentMetaMax bounds the read of a subagent's meta file.
const subagentMetaMax = 64 << 10

// subagentMeta is the part of Claude Code's meta file the chat reads.
type subagentMeta struct {
	AgentType   string `json:"agentType"`
	Description string `json:"description"`
	ToolUseID   string `json:"toolUseId"`
	Finished    bool   `json:"finished"`
}

// Subagents implements chat.SubagentSource.
func (Conversations) Subagents(main string) []chat.Subagent {
	if !strings.HasSuffix(main, ".jsonl") {
		return nil
	}
	dir := filepath.Join(strings.TrimSuffix(main, ".jsonl"), "subagents")
	items, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var files []chat.Subagent
	for _, item := range items {
		match := agentFile.FindStringSubmatch(item.Name())
		if match == nil || !item.Type().IsRegular() {
			continue
		}
		id := match[1]
		meta, ok := metaOf(filepath.Join(dir, "agent-"+id+".meta.json"))
		if !ok || meta.ToolUseID == "" {
			continue
		}
		state := chat.SubagentRunning
		if meta.Finished {
			state = chat.SubagentCompleted
		}
		files = append(files, chat.Subagent{
			Path: filepath.Join(dir, item.Name()),
			Meta: chat.SubagentMeta{
				ID: id, ParentToolUseID: meta.ToolUseID, AgentType: meta.AgentType,
				Description: meta.Description, State: state,
			},
		})
	}
	return files
}

func metaOf(path string) (subagentMeta, bool) {
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > subagentMetaMax {
		return subagentMeta{}, false
	}
	raw, err := os.ReadFile(path) //nolint:gosec // a meta file in Claude Code's own subagents folder, its name checked
	if err != nil {
		return subagentMeta{}, false
	}
	var meta subagentMeta
	if json.Unmarshal(raw, &meta) != nil {
		return subagentMeta{}, false
	}
	return meta, true
}

// SubagentLine implements chat.SubagentSource: Claude Code's meta says how a
// subagent stands, and its lines' usage is counted in the console.
func (Conversations) SubagentLine([]byte) (string, int64) { return "", 0 }
