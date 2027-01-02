package claude

import (
	"encoding/base64"
	"encoding/binary"
	"strings"
)

// narrationKind is what a signature calls a note the agent wrote for the
// person between two tool calls. Newer models send the note's summary as a
// thinking block; Claude Code prints it as a message marked "summary".
const narrationKind = "narration"

// Where a thinking block's signature says its kind: field 8 of field 1 of
// field 2. Anthropic documents the signature as opaque. Claude Code 2.1.358
// reads the kind from here, and its transcript says it nowhere else.
var kindPath = []uint64{2, 1, 8}

// The protobuf wire types a signature is made of.
const (
	wireVarint  = 0
	wireFixed64 = 1
	wireBytes   = 2
	wireFixed32 = 5
)

// isNote is whether a thinking block is a note to the person. A signature that
// does not read as expected is the agent's thinking, which the chat folds.
func isNote(signature string) bool {
	message, err := base64.RawStdEncoding.DecodeString(strings.TrimRight(signature, "="))
	if err != nil {
		return false
	}
	for _, field := range kindPath {
		var ok bool
		if message, ok = bytesField(message, field); !ok {
			return false
		}
	}
	return string(message) == narrationKind
}

// bytesField is the last value of a length-delimited field of a protobuf
// message, which is the one that counts when a field is repeated. None when
// the message has no such field or does not parse to its end.
func bytesField(message []byte, want uint64) (value []byte, found bool) {
	for len(message) > 0 {
		tag, n := binary.Uvarint(message)
		if n <= 0 {
			return nil, false
		}
		message = message[n:]
		var size uint64
		switch tag & 7 {
		case wireVarint:
			_, n = binary.Uvarint(message)
			if n <= 0 {
				return nil, false
			}
			size = uint64(n)
		case wireFixed64:
			size = 8
		case wireFixed32:
			size = 4
		case wireBytes:
			size, n = binary.Uvarint(message)
			if n <= 0 {
				return nil, false
			}
			message = message[n:]
		default:
			return nil, false
		}
		if size > uint64(len(message)) {
			return nil, false
		}
		if tag>>3 == want && tag&7 == wireBytes {
			value, found = message[:size], true
		}
		message = message[size:]
	}
	return value, found
}
