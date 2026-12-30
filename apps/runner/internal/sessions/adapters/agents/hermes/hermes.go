// Package hermes is what the runner knows of Hermes beyond its catalog entry:
// how to read its conversations (`conversation.go`, out of `database.go`, as
// the chat's `entries.go`, its questions in `question.go`) and its screen
// (`screen.json`).
package hermes

import _ "embed" // the screen manifest

// Screen is Hermes' screen manifest, for the engine in
// `sessions/adapters/manifest`.
//
//go:embed screen.json
var Screen []byte
