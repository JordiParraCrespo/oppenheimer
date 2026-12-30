// Package fx is what the runner knows of fx beyond its catalog entry: how to
// read its screen (`screen.json`).
package fx

import _ "embed" // the screen manifest

// Screen is fx's screen manifest, for the engine in
// `sessions/adapters/manifest`.
//
//go:embed screen.json
var Screen []byte
