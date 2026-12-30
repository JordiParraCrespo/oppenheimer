package antigravity

import (
	"context"
	"database/sql"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"time"

	"google.golang.org/protobuf/encoding/protowire"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// A turn that failed (1.6.4) is a step agy leaves out of the transcript: only
// the conversation's own database (`conversations/<id>.db`) has it, as one
// protobuf message in the step's `step_payload`. These are the numbers of the
// fields read there.
const (
	errorStep = 17

	payloadMeta    protowire.Number = 5
	payloadError   protowire.Number = 24
	metaCreated    protowire.Number = 1
	createdSeconds protowire.Number = 1
	errorDetails   protowire.Number = 3
	// detailsTitle is there only on the error that ended the turn ("Agent
	// execution terminated due to error."), not on one agy tried again after.
	detailsTitle   protowire.Number = 1
	detailsMessage protowire.Number = 2
)

// attempt is the error of a request agy tries again (1.6.4, up to eight
// times over some minutes), which it writes to the transcript as each fails.
var attempt = regexp.MustCompile(`^API error \(attempt \d+\): `)

// apiError is what the model's API answered, within agy's words around it.
var apiError = regexp.MustCompile(`(?s)Error (\d+), Message: (.*), Status: \w*, Details: `)

// failure is the error that ended a turn between two steps, neither of them
// included, as the agent's last words; none when no turn failed there.
func (c *reading) failure(after, before int) [][]byte {
	step, message, seconds := failedStep(c.home, c.conversation, after, before)
	if message == "" {
		return nil
	}
	return failed("agy:"+strconv.Itoa(step), time.Unix(seconds, 0).UTC().Format(time.RFC3339), message)
}

// failed is an error as the agent's words, which ends its turn in the chat.
func failed(id, at, message string) [][]byte {
	text, cut := chat.Truncate(errorText(message), chat.TextMax)
	return chat.Encode(chat.Entry{
		Type: "assistant", UUID: id, Timestamp: at,
		Message: chat.Message{Role: "assistant", Content: []chat.Block{{Type: "text", Text: text, Truncated: cut}}},
	})
}

// errorText is an error in the words of the API that answered it, or as agy
// wrote it.
func errorText(message string) string {
	if said := apiError.FindStringSubmatch(message); said != nil {
		return "**API error " + said[1] + "**: " + said[2]
	}
	return message
}

// failedStep reads the error that ended a turn, and when, off the last such
// step between two others.
func failedStep(home, conversation string, after, before int) (step int, message string, seconds int64) {
	db, ok := openDatabase(filepath.Join(home, "conversations", conversation+".db"))
	if !ok {
		return 0, "", 0
	}
	defer func() { _ = db.Close() }()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	var payload []byte
	err := db.QueryRowContext(ctx,
		"SELECT idx, step_payload FROM steps WHERE step_type = ? AND idx > ? AND idx < ? ORDER BY idx DESC LIMIT 1",
		errorStep, after, before,
	).Scan(&step, &payload)
	if err != nil {
		return 0, "", 0
	}
	details := field(field(payload, payloadError), errorDetails)
	if len(field(details, detailsTitle)) == 0 {
		return 0, "", 0
	}
	created, _ := protowire.ConsumeVarint(field(field(field(payload, payloadMeta), metaCreated), createdSeconds))
	return step, string(field(details, detailsMessage)), int64(created) //nolint:gosec // a time in seconds
}

// terminalFailure reports whether conversation's last recorded step in
// `conversations/<id>.db` is a terminal error step (one with a details title),
// which agy omits from `transcript_full.jsonl` while returning the summary
// status to `CASCADE_RUN_STATUS_IDLE`.
func terminalFailure(home, conversation string) bool {
	db, ok := openDatabase(filepath.Join(home, "conversations", conversation+".db"))
	if !ok {
		return false
	}
	defer func() { _ = db.Close() }()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	var stepType int
	var payload []byte
	err := db.QueryRowContext(ctx,
		"SELECT step_type, step_payload FROM steps ORDER BY idx DESC LIMIT 1",
	).Scan(&stepType, &payload)
	if err != nil || stepType != errorStep {
		return false
	}
	details := field(field(payload, payloadError), errorDetails)
	return len(field(details, detailsTitle)) > 0
}

// field is the value of a message's first field of that number: the bytes of
// a nested one, or a number still encoded; none when it is not there.
func field(message []byte, number protowire.Number) []byte {
	for len(message) > 0 {
		num, kind, n := protowire.ConsumeTag(message)
		if n < 0 {
			return nil
		}
		message = message[n:]
		size := protowire.ConsumeFieldValue(num, kind, message)
		if size < 0 {
			return nil
		}
		if num == number {
			if kind == protowire.BytesType {
				value, _ := protowire.ConsumeBytes(message)
				return value
			}
			return message[:size]
		}
		message = message[size:]
	}
	return nil
}

// openDatabase opens one of agy's databases read-only.
func openDatabase(path string) (*sql.DB, bool) {
	if _, err := os.Stat(path); err != nil {
		return nil, false
	}
	dsn := (&url.URL{
		Scheme:   "file",
		Path:     path,
		RawQuery: "mode=ro&_pragma=busy_timeout(2000)&_pragma=query_only(1)",
	}).String()
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, false
	}
	return db, true
}
