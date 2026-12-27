package command

// root is the whole command line, in the order `runner help` lists it. A
// bare `runner` is the host agent.
func root() *Command {
	return &Command{
		Default: "run",
		Subcommands: []*Command{
			register(),
			identities(),
			unpair(),
			install(),
			uninstall(),
			status(),
			doctor(),
			update(),
			workspaces(),
			sessions(),
			agents(),
			tools(),
			desktop(),
			exec(),
			browser(),
			remoteControl(),
			computer(),
			skill(),
			mcp(),
			bot(),
			run(),
			credentialHelper(),
			pty(),
			statusLine(),
			selfCheck(),
			serve(),
			version(),
		},
	}
}
