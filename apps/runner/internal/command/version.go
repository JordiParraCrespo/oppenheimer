package command

import (
	"context"
	"fmt"
	"runtime"
)

func version() *Command {
	return &Command{
		Name:    "version",
		Aliases: []string{"--version", "-v"},
		Section: sectionService,
		Summary: "version, commit and platform",
		Run: func(_ context.Context, env Env, _ []string) (int, error) {
			_, err := fmt.Fprintf(env.Out, "oppenheimer-runner %s %s %s/%s\n", env.Version, env.Commit, runtime.GOOS, runtime.GOARCH)
			return outcome(err)
		},
	}
}
