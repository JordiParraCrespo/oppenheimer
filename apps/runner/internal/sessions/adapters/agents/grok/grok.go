// Package grok is what the runner knows of Grok beyond its catalog entry:
// how to read its conversations (`conversation.go`) and its screen
// (`screen.json`).
package grok

import _ "embed" // the screen manifest

// Screen is Grok's screen manifest, for the engine in
// `sessions/adapters/manifest`.
//
//go:embed screen.json
var Screen []byte
