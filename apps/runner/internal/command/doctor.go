package command

import (
	"context"
	"flag"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func doctor() *Command {
	var opts cli.DoctorOptions
	return &Command{
		Name:    "doctor",
		Section: sectionSetUp,
		Usage:   "[--json] [--report FILE]",
		Summary: "what is wrong with this host and how to fix it\n(exits 1 when something keeps it from being used)",
		Flags: func(fs *flag.FlagSet) {
			fs.BoolVar(&opts.JSON, "json", false, "print the report as JSON")
			fs.StringVar(&opts.Report, "report", "", "also write everything a bug report needs to this file")
		},
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			healthy, err := cli.Doctor(ctx, env.Version, env.Out, opts)
			if err == nil && !healthy {
				return cli.ExitFailure, nil
			}
			return outcome(err)
		},
	}
}
