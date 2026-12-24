// Package qwen is what the runner knows of Qwen Code beyond its catalog
// entry: how to read its conversations (`conversation.go`) and its screen
// (`screen.json`).
package qwen

import _ "embed" // the screen manifest

// Screen is Qwen Code's screen manifest, for the engine in
// `sessions/adapters/manifest`.
//
//go:embed screen.json
var Screen []byte
