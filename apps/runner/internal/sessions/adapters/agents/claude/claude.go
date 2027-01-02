// Package claude is what the runner knows of Claude Code beyond its catalog
// entry: how to read its conversations (`conversation.go`), which of its
// thoughts are notes to the person (`note.go`), its subagents
// (`subagents.go`), its questions (`questions.go`), what it used (`usage.go`)
// and its screen (`screen.json`), and how to tell it a folder is trusted
// (`trust.go`).
package claude

import _ "embed" // the screen manifest

// Screen is Claude Code's screen manifest, for the engine in
// `sessions/adapters/manifest`.
//
//go:embed screen.json
var Screen []byte
