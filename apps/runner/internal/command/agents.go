package command

// agents is the agent CLIs: the round `run` does hourly, now, and the
// catalog's installers, user-level.
func agents() *Command {
	return &Command{
		Name:        "agents",
		Section:     sectionAgents,
		Subcommands: []*Command{agentsUpdate(), agentsReady(), agentsInstall()},
	}
}
