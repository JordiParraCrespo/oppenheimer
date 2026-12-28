package host

import (
	"context"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/system"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// What the rest of the runner asks about the machine without a Module: each
// reads it as it is now.

// Platform is the operating system and its version.
func Platform(ctx context.Context) (domain.Platform, string, error) {
	return system.New().Platform(ctx)
}

// BootTime is when the machine last started; ok is false when it does not say.
func BootTime(ctx context.Context) (at time.Time, ok bool) { return system.BootTime(ctx) }

// BootID names the machine's current boot: another boot has another, whatever
// the clock did. "" when the machine does not say.
func BootID(ctx context.Context) string { return system.BootID(ctx) }

// AvailableMemory is the memory a new process could take, in bytes; 0 where
// the platform does not say.
func AvailableMemory() uint64 { return system.AvailableMemory() }

// Ephemeral is why this machine looks like one that disappears (a container,
// a CI job), empty when it does not.
func Ephemeral(getenv func(string) string) []string { return system.Ephemeral(getenv) }

// ClaudeAccount is the claude.ai account the Claude Code whose config file is
// at path is signed in as, "" for none.
func ClaudeAccount(path string) string { return system.ClaudeAccount(path) }
