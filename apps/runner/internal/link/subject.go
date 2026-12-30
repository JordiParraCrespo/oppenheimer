package link

import (
	"encoding/json"
	"log/slog"
	"reflect"
)

// Subject is what a message is about, for a log line: its type and ids, never
// what it carries, which may be somebody's words or a secret.
type Subject struct {
	Type      string
	CommandID string
	SessionID string
}

// SubjectOf reads m's subject. Every message names its ids the same way
// (CommandID, SessionID), and one without them has none.
func SubjectOf(m Body) Subject {
	fields := reflect.Indirect(reflect.ValueOf(m))
	id := func(name string) string {
		if field := fields.FieldByName(name); field.IsValid() && field.Kind() == reflect.String {
			return field.String()
		}
		return ""
	}
	return Subject{Type: m.MessageType(), CommandID: id("CommandID"), SessionID: id("SessionID")}
}

// Subject reads msg's subject off its bytes, for one that may not read as its
// own type: an id that does not read is left out.
func (m Message) Subject() Subject {
	var ids struct {
		CommandID string `json:"commandId"`
		SessionID string `json:"sessionId"`
	}
	_ = json.Unmarshal(m.Raw, &ids)
	return Subject{Type: m.Type, CommandID: ids.CommandID, SessionID: ids.SessionID}
}

// LogValue implements slog.LogValuer.
func (s Subject) LogValue() slog.Value {
	attrs := []slog.Attr{slog.String("type", s.Type)}
	if s.CommandID != "" {
		attrs = append(attrs, slog.String("id", s.CommandID))
	}
	if s.SessionID != "" {
		attrs = append(attrs, slog.String("session", s.SessionID))
	}
	return slog.GroupValue(attrs...)
}
