package hermes

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"slices"
	"time"

	// The SQLite driver, for the database Hermes keeps (read only).
	_ "modernc.org/sqlite"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

const (
	// startedSlack is how much earlier than the session's creation a
	// conversation may say it started: the two clocks are the same machine's,
	// but Hermes stamps the row from its own process.
	startedSlack = 5 * time.Second
	// chainMax bounds the compaction chain walked back, as Hermes' own
	// reader does.
	chainMax = 100
)

// cliSources are the `source` a conversation started from Hermes' CLI
// records (`CLI_FAMILY_SOURCES`): a subagent's or a gateway's never is the
// session's, even where it inherits the directory.
var cliSources = []string{"cli", "oneshot"}

// unsaidKinds are the `display_kind` of rows nobody said: scaffolding Hermes
// hides, and the results of background work it hands the model as the
// person's turn (`session_rules/display_kinds.py`).
var unsaidKinds = []string{"hidden", "internal_notification", "process_complete", "async_delegation_complete"}

// message is one row of Hermes' `messages`, as the chat reads it.
type message struct {
	id         int64
	session    string
	role       string
	content    string
	toolCalls  string
	toolCallID string
	toolName   string
	reasoning  string
	at         float64
	// uid is the message's `message_uid`, which a compaction's copy keeps.
	uid string
	// summary is whether the row carries a compaction's summary.
	summary bool
	// active and compacted are the row's flags: live, and archived by a
	// compaction. Only one of them set is a row the chat shows.
	active, compacted bool
	// modelOnly is a row Hermes keeps for the model, never shown as words
	// somebody said.
	modelOnly bool
	// interrupted is a row that ends a turn the person stopped.
	interrupted bool
	// failure is why the turn this row ends failed.
	failure string
	// held is a row Hermes hides until its turn ends, then shows or keeps
	// hidden, rewriting it in place.
	held bool
}

// visible is whether the row is one Hermes shows, before copies fold.
func (m message) visible() bool {
	return (m.active || m.compacted) && !m.modelOnly
}

// conversation is where a session's conversation stands: its rows,
// first to last, and what moves when one of them is rewritten or undone.
type conversation struct {
	ids []string
	// revision is the sum of the rows' `transcript_revision`, which Hermes
	// bumps on a rewrite in place.
	revision int64
}

// open opens the database read only, or nil while there is none yet.
func (h Conversations) open() (*sql.DB, error) {
	if h.State == "" {
		return nil, nil
	}
	if _, err := os.Stat(h.State); errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	dsn := (&url.URL{Scheme: "file", Path: h.State, RawQuery: "mode=ro&_pragma=busy_timeout(2000)&_pragma=query_only(1)"}).String()
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	return db, nil
}

// conversation finds the session's conversation, or none yet: Hermes writes
// its row with the first message.
func (h Conversations) conversation(ctx context.Context, db *sql.DB, session domain.Session) (conversation, error) {
	cwd := session.Cwd()
	if cwd == "" {
		return conversation{}, nil
	}
	dirs := make([]string, 0, 2)
	for dir := range chat.SameDirectory(cwd) {
		dirs = append(dirs, dir)
	}
	columns, err := columnsOf(ctx, db, "sessions")
	if err != nil {
		return conversation{}, err
	}
	query := `SELECT id FROM sessions WHERE cwd IN (SELECT value FROM json_each(?1)) AND started_at >= ?2
		 AND source IN (SELECT value FROM json_each(?3)) ORDER BY started_at DESC, id DESC LIMIT 1`
	if columns["created_source"] {
		// Hermes' gateway, which runs the turns now, writes `local` over the
		// source of the conversations it serves and keeps it here.
		query = `SELECT id FROM sessions WHERE cwd IN (SELECT value FROM json_each(?1)) AND started_at >= ?2
		 AND CASE source WHEN 'local' THEN created_source ELSE source END IN (SELECT value FROM json_each(?3))
		 ORDER BY started_at DESC, id DESC LIMIT 1`
	}
	var tip string
	err = db.QueryRowContext(ctx, query,
		jsonList(dirs), float64(session.Created.Add(-startedSlack).UnixMilli())/1000, jsonList(cliSources)).Scan(&tip)
	if errors.Is(err, sql.ErrNoRows) {
		return conversation{}, nil
	}
	if err != nil {
		return conversation{}, err
	}
	// Back along the compaction chain to its first row.
	ids := []string{tip}
	seen := map[string]bool{tip: true}
	for current := tip; len(ids) < chainMax; {
		var parent sql.NullString
		var reason sql.NullString
		err := db.QueryRowContext(ctx,
			`SELECT p.id, p.end_reason FROM sessions c JOIN sessions p ON p.id = c.parent_session_id WHERE c.id = ?`,
			current).Scan(&parent, &reason)
		if errors.Is(err, sql.ErrNoRows) {
			break
		}
		if err != nil {
			return conversation{}, err
		}
		if !parent.Valid || reason.String != "compression" || seen[parent.String] {
			break
		}
		seen[parent.String] = true
		ids = append([]string{parent.String}, ids...)
		current = parent.String
	}
	found := conversation{ids: ids}
	if !columns["transcript_revision"] {
		// Hermes before schema 32 counts no rewrites: an undo still shows.
		return found, nil
	}
	err = db.QueryRowContext(ctx,
		`SELECT COALESCE(SUM(transcript_revision), 0) FROM sessions WHERE id IN (SELECT value FROM json_each(?))`,
		jsonList(ids)).Scan(&found.revision)
	return found, err
}

// columnsOf are the columns table has in this database.
func columnsOf(ctx context.Context, db *sql.DB, table string) (map[string]bool, error) {
	rows, err := db.QueryContext(ctx, `SELECT name FROM pragma_table_info(?)`, table)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	columns := map[string]bool{}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		columns[name] = true
	}
	return columns, rows.Err()
}

// messages are the conversation's rows with an id past after, first to
// last, those the chat does not show included: the caller moves past them.
func (h Conversations) messages(ctx context.Context, db *sql.DB, ids []string, after int64) ([]message, error) {
	rows, err := db.QueryContext(ctx,
		`SELECT * FROM messages WHERE session_id IN (SELECT value FROM json_each(?)) AND id > ? ORDER BY id`,
		jsonList(ids), after)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	names, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	values := make([]any, len(names))
	targets := make([]any, len(names))
	for i := range values {
		targets[i] = &values[i]
	}
	var out []message
	for rows.Next() {
		if err := rows.Scan(targets...); err != nil {
			return nil, err
		}
		row := make(map[string]any, len(names))
		for i, name := range names {
			row[name] = values[i]
		}
		out = append(out, messageOf(row))
	}
	return out, rows.Err()
}

// messageOf reads one row of `messages`, a column it lacks as Hermes'
// default: live, not archived, shown.
func messageOf(row map[string]any) message {
	text := func(name string) string {
		switch v := row[name].(type) {
		case string:
			return v
		case []byte:
			return string(v)
		}
		return ""
	}
	number := func(name string, fallback float64) float64 {
		switch v := row[name].(type) {
		case int64:
			return float64(v)
		case float64:
			return v
		}
		return fallback
	}
	id, _ := row["id"].(int64)
	m := message{
		id: id, session: text("session_id"), role: text("role"), content: text("content"),
		toolCalls: text("tool_calls"), toolCallID: text("tool_call_id"), toolName: text("tool_name"),
		reasoning: text("reasoning"), at: number("timestamp", 0), uid: text("message_uid"),
		summary: row["_compressed_summary"] != nil && number("_compressed_summary", 1) != 0,
		active:  number("active", 1) != 0, compacted: number("compacted", 0) != 0,
	}
	var display struct {
		ModelOnly   any `json:"model_only"`
		Interrupted any `json:"interrupted"`
		Pending     any `json:"pending_silence_turn"`
		Error       any `json:"error"`
	}
	if meta := text("display_metadata"); meta != "" && json.Unmarshal([]byte(meta), &display) == nil {
		m.modelOnly = truthy(display.ModelOnly)
		m.interrupted = truthy(display.Interrupted)
		m.failure, _ = display.Error.(string)
		m.held = truthy(display.Pending) && text("display_kind") == "hidden"
	}
	m.modelOnly = m.modelOnly || slices.Contains(unsaidKinds, text("display_kind"))
	return m
}

// truthy is a JSON value as Python's bool reads it.
func truthy(v any) bool {
	switch v := v.(type) {
	case bool:
		return v
	case float64:
		return v != 0
	case string:
		return v != ""
	case nil:
		return false
	case []any:
		return len(v) > 0
	case map[string]any:
		return len(v) > 0
	}
	return true
}

// shown counts the conversation's rows the chat shows up to id through, which
// moves when one already sent is undone.
// It counts by the flags alone, as messages' visible does before
// `model_only`, which an undo does not move.
func (h Conversations) shown(ctx context.Context, db *sql.DB, ids []string, through int64) (int, error) {
	columns, err := columnsOf(ctx, db, "messages")
	if err != nil {
		return 0, err
	}
	query := `SELECT COUNT(*) FROM messages WHERE session_id IN (SELECT value FROM json_each(?)) AND id <= ?`
	switch {
	case columns["active"] && columns["compacted"]:
		query = `SELECT COUNT(*) FROM messages WHERE session_id IN (SELECT value FROM json_each(?)) AND (active = 1 OR compacted = 1) AND id <= ?`
	case columns["active"]:
		query = `SELECT COUNT(*) FROM messages WHERE session_id IN (SELECT value FROM json_each(?)) AND active = 1 AND id <= ?`
	}
	var n int
	err = db.QueryRowContext(ctx, query, jsonList(ids), through).Scan(&n)
	return n, err
}

// jsonList is values as one JSON array, which a query reads with
// `json_each`: a list in one parameter, so no query is ever built from text.
func jsonList(values []string) string {
	encoded, _ := json.Marshal(values)
	return string(encoded)
}
