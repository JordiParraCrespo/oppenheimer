// Command runner is the Oppenheimer host agent and the service template it
// grew from: one binary, one version. Its commands are internal/command.
package main

import (
	"context"
	"os"
	"os/signal"
	"syscall"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/command"
)

// Stamped by the build (-ldflags "-X main.version=…").
var (
	version = "dev"
	commit  = ""
)

func main() { os.Exit(run()) }

// run is separate from main so the signal handler is torn down before the
// process exits: os.Exit skips deferred calls.
func run() int {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	return command.Main(ctx, os.Args[1:], command.Env{
		Version: version, Commit: commit, In: os.Stdin, Out: os.Stdout, Err: os.Stderr,
	})
}
