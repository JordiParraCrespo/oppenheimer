package command

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsShow() *Command {
	return &Command{
		Name:    "show",
		Section: sectionInside,
		Usage:   "<spec.json | ->",
		Summary: "show the person a chart, figures or a table in its chat",
		Args:    one,
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withDelegation(env, func(d cli.Delegation) error { return d.ShowVisual(ctx, args[0]) })
		},
	}
}
