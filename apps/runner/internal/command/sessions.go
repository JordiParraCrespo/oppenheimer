package command

// sessions is the sessions on this host: what a person uses here, beside the
// console, and what an agent in one calls to start and hear from others.
func sessions() *Command {
	return &Command{
		Name:    "sessions",
		Aliases: []string{"session"},
		Section: sectionSession,
		Default: "ls",
		Subcommands: []*Command{
			sessionsList(),
			sessionsCreate(),
			sessionsAttach(),
			sessionsWindow(),
			sessionsRestart(),
			sessionsClose(),
			sessionsKeep(),
			sessionsRun(),
			sessionsSend(),
			sessionsWait(),
			sessionsReport(),
			sessionsChildren(),
			sessionsSendFile(),
			sessionsShow(),
			sessionsNotify(),
			sessionsWatchPR(),
			sessionsWakeIn(),
		},
	}
}
