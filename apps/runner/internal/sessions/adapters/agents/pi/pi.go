// Package pi is what the runner knows of Pi beyond its catalog entry: how to
// read its screen (`screen.json`).
package pi

import _ "embed" // the screen manifest

// Screen is Pi's screen manifest, for the engine in
// `sessions/adapters/manifest`.
//
//go:embed screen.json
var Screen []byte
