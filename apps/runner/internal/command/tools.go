package command

// tools is the host tools: what is there and how to get what is not.
func tools() *Command {
	return &Command{
		Name:        "tools",
		Section:     sectionAgents,
		Default:     "ls",
		Subcommands: []*Command{toolsList(), toolsInstall()},
	}
}
