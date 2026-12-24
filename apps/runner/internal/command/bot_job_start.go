package command

import (
	"context"
	"flag"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func botJobStart() *Command {
	var name string
	var publish stringList
	return &Command{
		Name:  "start",
		Usage: "--name N [--publish files/…|state/…]... -- CMD [ARGS...]",
		Summary: "run CMD in the bot's home past the end of its turn; the bot is\n" +
			"woken with the outcome, and a success moves what it named\n" +
			"from $OPPENHEIMER_JOB_OUT into place (at most 4 at once, 24 h each)",
		Args:    atLeast(1),
		Parsing: flagsFirst,
		Flags: func(fs *flag.FlagSet) {
			fs.StringVar(&name, "name", "", "a short name for the job: lowercase letters, digits, dots, dashes")
			fs.Var(&publish, "publish", "a path under files/ or state/ to move into place from $OPPENHEIMER_JOB_OUT when it succeeds (repeat)")
		},
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			if name == "" {
				return refuse("--name is required")
			}
			return withJobs(env, func(j cli.BotJobs) error { return j.Start(ctx, name, publish, args) })
		},
	}
}

// stringList is a flag given more than once.
type stringList []string

func (l *stringList) String() string     { return strings.Join(*l, ",") }
func (l *stringList) Set(v string) error { *l = append(*l, v); return nil }
