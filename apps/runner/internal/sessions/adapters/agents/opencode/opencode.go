// Package opencode is what the runner knows of OpenCode beyond its catalog entry:
// how to read its conversations (`conversation.go`) and its screen
// (`screen.json`).
package opencode

import _ "embed" // the screen manifest

// Screen is OpenCode's screen manifest, for the engine in
// `sessions/adapters/manifest`.
//
//go:embed screen.json
var Screen []byte
