package antigravity

import (
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// Antigravity runs each subagent (`invoke_subagent`) as a conversation of its
// own under `brain/<id>/.system_generated/logs/transcript_full.jsonl`, linked
// to its parent in `conversation_summaries.db` (`parent_conversation_id`,
// `spawner_conversation_id`, `agent_name`, `status`, `killed`). The parent's
// `invoke_subagent` result names the child's `conversationId`, which the
// console matches to attach the subagent's line to that call. Read off agy
// 1.6.5's live sessions.

const (
	// subagentDepthMax bounds recursive descendant traversal in SQLite.
	subagentDepthMax = 8
	// subagentRowsMax bounds how many descendants one session reads at once.
	subagentRowsMax = 256
)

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
	rows := summaryChildren(a.Home, root)
	if len(rows) == 0 {
		return nil
	}
	var files []chat.Subagent
	for _, row := range rows {
		path, _, ok := transcriptFile(a.Home, row.id, time.Time{})
		if !ok {
			continue
		}
		state := subagentState(row.status, row.killed)
		if state == chat.SubagentCompleted && terminalFailure(a.Home, row.id) {
			state = chat.SubagentFailed
		}
		files = append(files, chat.Subagent{
			Path: path,
			Meta: chat.SubagentMeta{
				ID:        row.id,
				AgentType: row.agentName,
				State:     state,
			},
		})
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
	if killed || strings.Contains(status, "CANCEL") {
		return chat.SubagentStopped
	}
	if strings.Contains(status, "ERROR") || strings.Contains(status, "FAIL") {
		return chat.SubagentFailed
	}
	if status == idleStatus {
		return chat.SubagentCompleted
	}
	return chat.SubagentRunning
}

type summaryChild struct {
	id        string
	agentName string
	status    string
	killed    bool
}

// summaryChildren queries `conversation_summaries.db` read-only for all
// descendants of root (walking `parent_conversation_id` and
// `spawner_conversation_id` recursively in SQLite so unrelated sessions never
// crowd out a session's own subagents).
func summaryChildren(home, root string) []summaryChild {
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
			return "COALESCE(cs." + name + ", '')"
		}
		return "''"
	}
	colOrZero := func(name string) string {
		if cols[name] {
			return "COALESCE(cs." + name + ", 0)"
		}
		return "0"
	}
	var linkCond string
	switch {
	case cols["parent_conversation_id"] && cols["spawner_conversation_id"]:
		linkCond = "(COALESCE(cs.parent_conversation_id, '') = d.id OR COALESCE(cs.spawner_conversation_id, '') = d.id)"
	case cols["parent_conversation_id"]:
		linkCond = "COALESCE(cs.parent_conversation_id, '') = d.id"
	default:
		linkCond = "COALESCE(cs.spawner_conversation_id, '') = d.id"
	}
	orderBy := ""
	if cols["last_modified_time"] {
		orderBy = " ORDER BY COALESCE(cs.last_modified_time, 0) DESC"
	}
	//nolint:gosec // every fragment is a static column name gated by PRAGMA table_info above; values use ? placeholders
	query := "WITH RECURSIVE desc(id, depth) AS (" +
		"SELECT ?, 0 " +
		"UNION " +
		"SELECT cs.conversation_id, d.depth + 1 " +
		"FROM conversation_summaries cs JOIN desc d ON " + linkCond + " " +
		"WHERE d.depth < ? AND cs.conversation_id IS NOT NULL AND cs.conversation_id != ''" +
		") " +
		"SELECT cs.conversation_id, " +
		colOrEmpty("agent_name") + ", " +
		colOrEmpty("status") + ", " +
		colOrZero("killed") +
		" FROM conversation_summaries cs " +
		"WHERE cs.conversation_id IN (SELECT id FROM desc WHERE depth > 0 AND id != ?)" + orderBy + " LIMIT ?"

	rows, err := db.QueryContext(ctx, query, root, subagentDepthMax, root, subagentRowsMax)
	if err != nil {
		return nil
	}
	defer func() { _ = rows.Close() }()

	var out []summaryChild
	for rows.Next() {
		var row summaryChild
		var killed int
		if rows.Scan(&row.id, &row.agentName, &row.status, &killed) != nil {
			continue
		}
		row.killed = killed != 0
		out = append(out, row)
	}
	return out
}
