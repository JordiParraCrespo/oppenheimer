package command

import (
	"context"
	"fmt"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func selfCheck() *Command {
	return &Command{
		Name:    "selfcheck",
		Section: sectionService,
		Summary: "what a staged binary must pass to be activated",
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				report, err := app.SelfCheck(ctx)
				if err != nil {
					return err
				}
				_, err = fmt.Fprintln(env.Out, string(report))
				return err
			})
		},
	}
}
