// Package omp is what the runner knows of Oh My Pi beyond its catalog entry: how to
// read its screen (`screen.json`).
package omp

import _ "embed" // the screen manifest

// Screen is Oh My Pi's screen manifest, for the engine in
// `sessions/adapters/manifest`.
//
//go:embed screen.json
var Screen []byte
