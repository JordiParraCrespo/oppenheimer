package link

import (
	"encoding/json"
	"reflect"
	"testing"
)

// What breaks this: a message that names its ids another way, or in another
// type, whose log line would then say nothing about which command it was.
func TestEveryMessagesIdsAreItsSubject(t *testing.T) {
	for _, messageType := range MessageTypes {
		message, _ := NewMessage(messageType)
		fields := reflect.TypeOf(message).Elem()
		want := Subject{Type: messageType}
		body := map[string]any{}
		for i := range fields.NumField() {
			switch fields.Field(i).Tag.Get("json") {
			case "commandId", "commandId,omitempty":
				body["commandId"], want.CommandID = "c-1", "c-1"
			case "sessionId", "sessionId,omitempty":
				body["sessionId"], want.SessionID = "s-1", "s-1"
			}
		}
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(raw, message); err != nil {
			t.Fatalf("%s: %v", messageType, err)
		}
		if got := SubjectOf(message.(Body)); got != want {
			t.Errorf("SubjectOf(%s) = %+v, want %+v", messageType, got, want)
		}
		if got := (Message{Type: messageType, Raw: raw}).Subject(); got != want {
			t.Errorf("Message{%s}.Subject() = %+v, want %+v", messageType, got, want)
		}
	}
}
