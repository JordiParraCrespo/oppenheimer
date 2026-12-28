package antigravity

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"time"

	// The SQLite driver, for the summaries (read only).
	_ "modernc.org/sqlite"
)

// summaryConversation queries `conversation_summaries.db` read-only as a
// fallback when `last_conversations.json` has not recorded the conversation.
// Subagent conversations (`parent_conversation_id != ""` or `nesting_depth > 0`)
// are excluded so a session never follows a child agent's transcript.
func summaryConversation(home string, dirs map[string]bool, since time.Time) string {
	db, ok := openSummaries(home)
	if !ok {
		return ""
	}
	defer func() { _ = db.Close() }()

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	cols := tableColumns(ctx, db)
	if !cols["conversation_id"] || !cols["workspace_uris"] {
		return ""
	}
	query := "SELECT conversation_id, workspace_uris FROM conversation_summaries"
	if cols["parent_conversation_id"] && cols["nesting_depth"] {
		query += " WHERE parent_conversation_id = '' AND nesting_depth = 0"
	} else if cols["parent_conversation_id"] {
		query += " WHERE parent_conversation_id = ''"
	}
	if cols["last_modified_time"] {
		query += " ORDER BY last_modified_time DESC"
	}
	query += " LIMIT ?"

	rows, err := db.QueryContext(ctx, query, summariesMax)
	if err != nil {
		return ""
	}
	defer func() { _ = rows.Close() }()

	pick := newest{home: home, since: since}
	for rows.Next() {
		var id, urisRaw string
		if rows.Scan(&id, &urisRaw) != nil || urisRaw == "" {
			continue
		}
		if workspaceURIsMatch(urisRaw, dirs) {
			pick.consider(id)
		}
	}
	return pick.path
}

// openSummaries opens `conversation_summaries.db` read-only.
func openSummaries(home string) (*sql.DB, bool) {
	dbPath := filepath.Join(home, "conversation_summaries.db")
	if _, err := os.Stat(dbPath); err != nil {
		return nil, false
	}
	dsn := (&url.URL{
		Scheme:   "file",
		Path:     dbPath,
		RawQuery: "mode=ro&_pragma=busy_timeout(2000)&_pragma=query_only(1)",
	}).String()
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, false
	}
	return db, true
}

// summaryRun reads one conversation's run status (`CASCADE_RUN_STATUS_*`)
// and the step index of the last prompt it took, off its summary row.
func summaryRun(home, conversation string) (string, int, bool) {
	db, ok := openSummaries(home)
	if !ok {
		return "", 0, false
	}
	defer func() { _ = db.Close() }()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	cols := tableColumns(ctx, db)
	if !cols["status"] || !cols["last_user_input_step_index"] {
		return "", 0, false
	}
	var status string
	var input int
	err := db.QueryRowContext(ctx,
		"SELECT status, last_user_input_step_index FROM conversation_summaries WHERE conversation_id = ?",
		conversation,
	).Scan(&status, &input)
	if err != nil {
		return "", 0, false
	}
	return status, input, true
}

func tableColumns(ctx context.Context, db *sql.DB) map[string]bool {
	rows, err := db.QueryContext(ctx, "PRAGMA table_info(conversation_summaries)")
	if err != nil {
		return nil
	}
	defer func() { _ = rows.Close() }()
	cols := map[string]bool{}
	for rows.Next() {
		var cid int
		var name, typ string
		var notNull int
		var dflt sql.NullString
		var pk int
		if rows.Scan(&cid, &name, &typ, &notNull, &dflt, &pk) == nil {
			cols[name] = true
		}
	}
	return cols
}

func workspaceURIsMatch(urisRaw string, dirs map[string]bool) bool {
	var uris []string
	if json.Unmarshal([]byte(urisRaw), &uris) != nil {
		return false
	}
	for _, raw := range uris {
		dir := uriPath(raw)
		if dir != "" && matchesDir(dir, dirs) {
			return true
		}
	}
	return false
}
