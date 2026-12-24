// Package codex is what the runner knows of Codex beyond its catalog entry:
// how to read its conversations (`conversation.go`), its subagents
// (`subagents.go`), what it used (`usage.go`) and its screen
// (`screen.json`), and how to tell it a folder is trusted (`trust.go`).
package codex

import _ "embed" // the screen manifest

// Screen is Codex's screen manifest, for the engine in
// `sessions/adapters/manifest`.
//
//go:embed screen.json
var Screen []byte
