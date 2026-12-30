package zcode

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"slices"
	"sync"

	// ZCode's database is SQLite; this driver is pure Go, as the runner is.
	_ "modernc.org/sqlite"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/parts"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// ZCode (`zai-org/ZCode`) keeps every conversation in one SQLite database,
// `~/.zcode/cli/db/db.sqlite`, as messages made of parts: a `session` row per
// conversation, a `message` row per message and a `part` row per part, each
// with its JSON in `data`. So the chat reads it with the shared follower
// (`transcript/parts`), over this store. Its guide calls
// the tables an implementation detail: this reads the few columns the
// follower needs and nothing else, opens the file read-only, and a ZCode
// whose tables moved reads as a store that cannot be read, which the
// follower retries, until this is changed to match.
//
// ZCode writes messages the person never sees beside theirs (its
// environment, the date, reminders), marked model-only; they are left out.
//
// What it costs ZCode: two reads of its database every couple of seconds,
// only while a browser is attached, on a connection of its own that never
// writes.

// store is the conversations in one ZCode database.
type store struct {
	path string

	once sync.Once
	db   *sql.DB
	err  error
}

var _ parts.Store = (*store)(nil)

// Conversations is ZCode's reader under the contract.
type Conversations struct {
	// Database is ZCode's conversation database, `~/.zcode/cli/db/db.sqlite`.
	Database string
}

var _ chat.Follower = Conversations{}

// Follow implements chat.Follower. The conversation is the newest root
// conversation in its directory touched since it launched, which a restart (a fresh ZCode, since it reopens none) moves to.
func (z Conversations) Follow(ctx context.Context, session domain.Session, entryMax, batchMax int, asks app.ChatAsks, emit func(app.ChatBatch) error) error {
	database := &store{path: z.Database}
	defer database.close()
	parts.Follow(ctx, parts.Options{
		Store: database, Since: session.Created.UnixMilli(), Directory: session.Cwd(),
		EntryMax: entryMax, BatchMax: batchMax, Older: asks.Older, Emit: emit,
		Questions: "zcode",
	})
	return nil
}

// open is the database, opened read-only on first use. A database that is
// not there yet is no error: ZCode makes it on its first conversation.
func (s *store) open() (*sql.DB, error) {
	if _, err := os.Stat(s.path); errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	s.once.Do(func() {
		s.db, s.err = sql.Open("sqlite", "file:"+s.path+"?mode=ro&_pragma=busy_timeout(2000)&_pragma=query_only(1)")
		if s.err == nil {
			s.db.SetMaxOpenConns(1)
		}
	})
	return s.db, s.err
}

func (s *store) close() {
	if s.db != nil {
		_ = s.db.Close()
	}
}

func (s *store) Sessions(ctx context.Context, directory string) ([]parts.Session, error) {
	db, err := s.open()
	if db == nil || err != nil {
		return nil, err
	}
	query := `SELECT id, COALESCE(parent_id, ''), directory, time_updated FROM session WHERE time_deleted IS NULL AND time_archived IS NULL`
	var args []any
	if directory != "" {
		query += ` AND directory = ?`
		args = append(args, directory)
	}
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	var sessions []parts.Session
	for rows.Next() {
		var row parts.Session
		if err := rows.Scan(&row.ID, &row.ParentID, &row.Directory, &row.Time.Updated); err != nil {
			return nil, err
		}
		sessions = append(sessions, row)
	}
	return sessions, rows.Err()
}

// message is a `message` row's data: OpenCode's message head, and the
// marks that say whether the person sees it.
type message struct {
	parts.Info
	Metadata struct {
		Visibility string `json:"visibility"`
	} `json:"metadata"`
	Semantics struct {
		UIVisibility string `json:"uiVisibility"`
	} `json:"semantics"`
}

// hidden is a message ZCode writes for the model alone.
func (m message) hidden() bool {
	return m.Metadata.Visibility == "model-only" || m.Semantics.UIVisibility == "hidden"
}

func (s *store) Messages(ctx context.Context, session string, limit int) ([]parts.Message, error) {
	db, err := s.open()
	if db == nil || err != nil {
		return nil, err
	}
	// The model-only messages are left out here rather than after the read,
	// so a window of limit counts only what the person sees: ZCode writes
	// several of them a turn, and a window of its last rows that held few
	// shown ones would read as the whole conversation.
	query := `SELECT id, data, time_created FROM message WHERE session_id = ?
		AND COALESCE(json_extract(data, '$.metadata.visibility'), '') <> 'model-only'
		AND COALESCE(json_extract(data, '$.semantics.uiVisibility'), '') <> 'hidden'
		ORDER BY time_created DESC, id DESC`
	args := []any{session}
	if limit > 0 {
		query += ` LIMIT ?`
		args = append(args, limit)
	}
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	var messages []parts.Message
	byID := map[string]int{}
	// oldest is the earliest message read: no part of the messages kept was
	// written before it.
	oldest := int64(0)
	for rows.Next() {
		var id, data string
		var created int64
		if err := rows.Scan(&id, &data, &created); err != nil {
			_ = rows.Close()
			return nil, err
		}
		oldest = created
		var head message
		if json.Unmarshal([]byte(data), &head) != nil || head.hidden() {
			continue
		}
		if head.Error != nil {
			// ZCode names every failure for the library that met it
			// (AiSdkModelAdapterError), one the person cut among them.
			head.Error.Name = "Error"
			if head.Error.Data.Code == "model_request_cancelled" {
				head.Error.Name = parts.Aborted
			}
		}
		head.ID = id
		byID[id] = len(messages)
		messages = append(messages, parts.Message{Info: head.Info})
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, err
	}
	_ = rows.Close()
	slices.Reverse(messages)
	for id, i := range byID {
		byID[id] = len(messages) - 1 - i
	}
	if len(messages) == 0 {
		return messages, nil
	}
	if err := s.readStops(ctx, db, session, oldest, messages); err != nil {
		return nil, err
	}
	if err := s.readParts(ctx, db, session, oldest, messages, byID); err != nil {
		return nil, err
	}
	return messages, nil
}

// readStops marks each reply the person stopped at a call. ZCode leaves it as
// one that goes on with its calls' answers, and says that it does not only to
// the model, in a message of its own right after.
func (s *store) readStops(ctx context.Context, db *sql.DB, session string, oldest int64, messages []parts.Message) error {
	rows, err := db.QueryContext(ctx, `SELECT time_created FROM message WHERE session_id = ? AND time_created >= ?
		AND json_extract(data, '$.metadata.source') = 'interrupt_marker'`, session, oldest)
	if err != nil {
		return err
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var at int64
		if err := rows.Scan(&at); err != nil {
			return err
		}
		for i := len(messages) - 1; i >= 0; i-- {
			info := &messages[i].Info
			if info.Time.Created > at {
				continue
			}
			if info.Role == "assistant" && info.Error == nil {
				info.Error = &parts.Failure{Name: parts.Aborted}
			}
			break
		}
	}
	return rows.Err()
}

// readParts fills in each message's parts, in the order the model said them
// (`blockIndex`: a quick call's row can be written before the thought that led
// to it): the conversation's parts written since oldest, kept for the messages
// read. A row that is no JSON costs its own part and no other.
func (s *store) readParts(ctx context.Context, db *sql.DB, session string, oldest int64, messages []parts.Message, byID map[string]int) error {
	rows, err := db.QueryContext(ctx,
		`SELECT message_id, id, data FROM part WHERE session_id = ? AND time_created >= ? 
		ORDER BY COALESCE(CASE WHEN json_valid(data) THEN json_extract(data, '$.blockIndex') END, sequence, 0), time_created, id`,
		session, oldest)
	if err != nil {
		return err
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var messageID, id, data string
		if err := rows.Scan(&messageID, &id, &data); err != nil {
			return err
		}
		var part parts.Part
		if json.Unmarshal([]byte(data), &part) != nil {
			continue
		}
		part.ID = id
		if part.Tool == "AskUserQuestion" {
			// The follower's name for a question, whose dialog Options.Questions names.
			part.Tool = "question"
		}
		if i, ok := byID[messageID]; ok {
			messages[i].Parts = append(messages[i].Parts, part)
		}
	}
	return rows.Err()
}

// Events says nothing: ZCode's database has no stream, so the follower reads
// it on its poll.
func (s *store) Events(ctx context.Context, _ func(string)) error {
	<-ctx.Done()
	return ctx.Err()
}
