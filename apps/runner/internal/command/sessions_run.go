package command

import (
	"context"
	"flag"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// sessionsRun starts a child session, from inside a session.
func sessionsRun() *Command {
	var opts cli.ChildOptions
	return &Command{
		Name:    "run",
		Section: sectionInside,
		Usage:   `[--agent A] [--repo R] [--outlive-parent] "task"`,
		Summary: "start a child session with a task",
		Args:    atLeast(1),
		Flags: func(fs *flag.FlagSet) {
			fs.StringVar(&opts.Agent, "agent", cli.DefaultChildAgent, cli.AgentChoices(true))
			fs.StringVar(&opts.Name, "name", "", "name for the child")
			fs.StringVar(&opts.Repo, "repo", "", "owner/name: the child's worktree is of this repository, cut from --base (default: this session's own repository, cut from its HEAD)")
			fs.StringVar(&opts.Base, "base", "", "cut the child's worktree from this branch on origin instead of from this session's HEAD")
			fs.BoolVar(&opts.Here, "here", false, "run the child in this session's own folder, on the same files, instead of a worktree of its own")
			fs.StringVar(&opts.Parent, "parent", "", "the parent session (default: the session this runs in)")
			fs.BoolVar(&opts.OutliveParent, "outlive-parent", false, "keep running when the parent ends")
			fs.BoolVar(&opts.Quiet, "quiet", false, "send the parent no notes when the child is blocked or ends")
			fs.BoolVar(&opts.Keep, "keep", false, "bring the child back on its own after a reboot")
		},
		Run: func(ctx context.Context, env Env, args []string) (int, error) {
			return withDelegation(env, func(d cli.Delegation) error { return d.Run(ctx, opts, strings.Join(args, " ")) })
		},
	}
}
