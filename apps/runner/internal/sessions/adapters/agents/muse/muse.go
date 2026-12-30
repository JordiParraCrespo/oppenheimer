// Package muse is what the runner knows of Muse beyond its catalog entry: how to
// read its screen (`screen.json`).
package muse

import _ "embed" // the screen manifest

// Screen is Muse's screen manifest, for the engine in
// `sessions/adapters/manifest`.
//
//go:embed screen.json
var Screen []byte
