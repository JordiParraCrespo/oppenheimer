package claude

import (
	"encoding/base64"
	"strings"

	"google.golang.org/protobuf/encoding/protowire"
)

// narrationKind is what a signature calls a note the agent wrote for the
// person between two tool calls. Newer models send the note's summary as a
// thinking block; Claude Code prints it as a message marked "summary".
const narrationKind = "narration"

// Where a thinking block's signature says its kind: field 8 of field 1 of
// field 2. Anthropic documents the signature as opaque. Claude Code 2.1.358
// reads the kind from here, and its transcript says it nowhere else.
var kindPath = []protowire.Number{2, 1, 8}

// isNote is whether a thinking block is a note to the person. A signature that
// does not read as expected is the agent's thinking, which the chat folds.
func isNote(signature string) bool {
	message, err := base64.RawStdEncoding.DecodeString(strings.TrimRight(signature, "="))
	if err != nil {
		return false
	}
	for _, number := range kindPath {
		var ok bool
		if message, ok = bytesField(message, number); !ok {
			return false
		}
	}
	return string(message) == narrationKind
}

// bytesField is the last value of a length-delimited field of a protobuf
// message, which is the one that counts when a field is repeated. None when
// the message has no such field or does not parse to its end.
func bytesField(message []byte, want protowire.Number) (value []byte, found bool) {
	for len(message) > 0 {
		number, kind, n := protowire.ConsumeTag(message)
		if n < 0 {
			return nil, false
		}
		message = message[n:]
		size := protowire.ConsumeFieldValue(number, kind, message)
		if size < 0 {
			return nil, false
		}
		if number == want && kind == protowire.BytesType {
			value, _ = protowire.ConsumeBytes(message)
			found = true
		}
		message = message[size:]
	}
	return value, found
}
