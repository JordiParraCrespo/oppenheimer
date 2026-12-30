// Package antigravity is what the runner knows of Antigravity (`agy`) beyond
// its catalog entry: how to read its conversations (`conversation.go`, with
// the summaries it keeps of them in `summaries.go`), the folders it trusts
// (`trust.go`) and its screen (`screen.json`).
package antigravity

import _ "embed" // the screen manifest

// Screen is Antigravity's screen manifest, for the engine in
// `sessions/adapters/manifest`.
//
//go:embed screen.json
var Screen []byte
