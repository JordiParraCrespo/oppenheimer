package command

import (
	"context"
	"flag"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

func sessionsCreate() *Command {
	var opts cli.CreateSessionOptions
	return &Command{
		Name:    "create",
		Aliases: []string{"new"},
		Usage:   "--repo owner/name [--remote URL] [--base main] [--agent claude]",
		Summary: "start a session on a branch of its own",
		Flags: func(fs *flag.FlagSet) {
			fs.StringVar(&opts.Repo, "repo", "", "owner/name (required)")
			fs.StringVar(&opts.Remote, "remote", "", "clone URL, the first time this host sees the repository")
			fs.StringVar(&opts.Base, "base", "main", "branch to cut the session's branch from")
			fs.StringVar(&opts.Branch, "branch", "", "branch name (default: oppenheimer/<session id>)")
			fs.StringVar(&opts.Name, "name", "", "name for the session")
			fs.StringVar(&opts.Agent, "agent", "claude", cli.AgentChoices(false))
			fs.BoolVar(&opts.Existing, "existing", false, "check out --branch instead of creating it")
			fs.StringVar(&opts.Account, "account", "", "the paired account the session is for (default: the first; runner identities lists them)")
		},
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			if opts.Repo == "" {
				return refuse("--repo is required")
			}
			return withApp(ctx, env, func(ctx context.Context, app *cli.App) error {
				return app.CreateSession(ctx, env.Out, opts)
			})
		},
	}
}
