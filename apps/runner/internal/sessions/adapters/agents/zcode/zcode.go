// Package zcode is what the runner knows of ZCode beyond its catalog entry: how
// to read its conversations (`conversation.go`) and its screen
// (`screen.json`), and how to give it a session's model (`model.go`).
package zcode

import _ "embed" // the screen manifest

// Screen is ZCode's screen manifest, for the engine in
// `sessions/adapters/manifest`.
//
//go:embed screen.json
var Screen []byte
