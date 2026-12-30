package command

import (
	"context"
	"flag"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// mcp is started by a session's agent as its MCP server. The runner names the
// session and the socket on its command line, since an agent may not pass its
// environment on to the server.
func mcp() *Command {
	var session, socket, bot string
	return &Command{
		Name:    "mcp",
		Section: sectionInside,
		Summary: "the same commands as an MCP server on stdio, which each session's agent is given",
		Flags: func(fs *flag.FlagSet) {
			fs.StringVar(&session, "session", "", "the session the tools act for (default: OPPENHEIMER_SESSION)")
			fs.StringVar(&socket, "socket", "", "the daemon's socket (default: OPPENHEIMER_SOCKET, else this host's)")
			fs.StringVar(&bot, "bot", "", "serve Oppenheimer's tools to the running turn of the bot with this home, not the session commands")
		},
		Run: func(ctx context.Context, env Env, _ []string) (int, error) {
			return withDelegation(env, func(d cli.Delegation) error {
				if socket != "" {
					d.Socket = socket
				}
				if bot != "" {
					return cli.BotMCP(ctx, env.In, env.Out, d, bot, env.Version)
				}
				if session != "" {
					d.Self = session
				}
				return cli.MCP(ctx, env.In, env.Out, d, env.Version)
			})
		},
	}
}
