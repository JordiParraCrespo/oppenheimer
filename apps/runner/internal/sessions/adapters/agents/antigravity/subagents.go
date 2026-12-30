package antigravity

import (
	"context"
	"encoding/json"
	"path/filepath"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// Antigravity runs each subagent (`invoke_subagent`) as a conversation of its
// own under `brain/<id>/.system_generated/logs/transcript_full.jsonl`, linked
// to its parent in `conversation_summaries.db` (`parent_conversation_id`,
// `spawner_conversation_id`, `agent_name`, `status`, `killed`). The parent's
// `invoke_subagent` result names the child's `conversationId`, which the
// console matches to attach the subagent card to that call. Read off agy
// 1.6.5's live sessions.

var _ chat.SubagentSource = Conversations{}

// Subagents implements chat.SubagentSource: every descendant conversation of
// main in `conversation_summaries.db` that has a transcript file on disk.
func (a Conversations) Subagents(main string) []chat.Subagent {
	if a.Home == "" {
		return nil
	}
	root := conversationIDOf(main)
	if root == "" {
		return nil
	}
	rows := summaryChildren(a.Home)
	if len(rows) == 0 {
		return nil
	}
	ours := map[string]bool{root: true}
	var files []chat.Subagent
	for grew := true; grew; {
		grew = false
		for _, row := range rows {
			if ours[row.id] || (!ours[row.parent] && !ours[row.spawner]) {
				continue
			}
			ours[row.id], grew = true, true
			path, _, ok := transcriptFile(a.Home, row.id, time.Time{})
			if !ok {
				continue
			}
			files = append(files, chat.Subagent{
				Path: path,
				Meta: chat.SubagentMeta{
					ID:        row.id,
					AgentType: row.agentName,
					State:     subagentState(row.status, row.killed),
				},
			})
		}
	}
	return files
}

// SubagentLine implements chat.SubagentSource: reads the context token count
// from each `PLANNER_RESPONSE` line; status comes from the summaries table.
func (Conversations) SubagentLine(line []byte) (string, int64) {
	var step struct {
		Source          string `json:"source"`
		Type            string `json:"type"`
		InputTokens     int64  `json:"input_tokens"`
		CacheReadTokens int64  `json:"cache_read_tokens"`
	}
	if json.Unmarshal(line, &step) != nil || step.Source != "MODEL" || step.Type != "PLANNER_RESPONSE" {
		return "", 0
	}
	return "", step.InputTokens + step.CacheReadTokens
}

func conversationIDOf(path string) string {
	id := filepath.Base(filepath.Dir(filepath.Dir(filepath.Dir(path))))
	if !chat.ConversationPattern.MatchString(id) {
		return ""
	}
	return id
}

func subagentState(status string, killed bool) string {
	if killed {
		return chat.SubagentStopped
	}
	if status == idleStatus {
		return chat.SubagentCompleted
	}
	return chat.SubagentRunning
}

type summaryChild struct {
	id        string
	parent    string
	spawner   string
	agentName string
	status    string
	killed    bool
}

// summaryChildren reads every non-root conversation row from
// `conversation_summaries.db` read-only.
func summaryChildren(home string) []summaryChild {
	db, ok := openSummaries(home)
	if !ok {
		return nil
	}
	defer func() { _ = db.Close() }()

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	cols := tableColumns(ctx, db)
	if !cols["conversation_id"] || (!cols["parent_conversation_id"] && !cols["spawner_conversation_id"]) {
		return nil
	}
	colOrEmpty := func(name string) string {
		if cols[name] {
			return name
		}
		return "''"
	}
	colOrZero := func(name string) string {
		if cols[name] {
			return name
		}
		return "0"
	}
	query := "SELECT conversation_id, " +
		colOrEmpty("parent_conversation_id") + ", " +
		colOrEmpty("spawner_conversation_id") + ", " +
		colOrEmpty("agent_name") + ", " +
		colOrEmpty("status") + ", " +
		colOrZero("killed") +
		" FROM conversation_summaries WHERE "
	switch {
	case cols["parent_conversation_id"] && cols["spawner_conversation_id"]:
		query += "parent_conversation_id != '' OR spawner_conversation_id != ''"
	case cols["parent_conversation_id"]:
		query += "parent_conversation_id != ''"
	default:
		query += "spawner_conversation_id != ''"
	}
	if cols["last_modified_time"] {
		query += " ORDER BY last_modified_time DESC"
	}
	query += " LIMIT ?"

	rows, err := db.QueryContext(ctx, query, summariesMax)
	if err != nil {
		return nil
	}
	defer func() { _ = rows.Close() }()

	var out []summaryChild
	for rows.Next() {
		var row summaryChild
		var killed int
		if rows.Scan(&row.id, &row.parent, &row.spawner, &row.agentName, &row.status, &killed) != nil {
			continue
		}
		row.killed = killed != 0
		out = append(out, row)
	}
	return out
}
