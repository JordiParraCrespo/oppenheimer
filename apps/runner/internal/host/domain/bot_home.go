package domain

import (
	"fmt"
	"strings"
)

// A bot's home is its own folder on a host, `<workspaces>/bots/<bot>/`, kept
// between its commands the way a session's folder is kept between its turns:
// a command that names no folder starts there (`host.exec`). It is laid out
// like the work folder's other managed folders: `.oppenheimer/meta.json` says
// it is a bot's and whose, the runner writes a README.md for the person and
// an AGENTS.md for the bot, and the folders below say where each kind of file
// goes, so what a bot writes for itself (a script, a skill, a note) is found
// again on its next turn instead of being written again.
const (
	// BotHomeScripts holds the scripts a bot writes to do a job again.
	BotHomeScripts = "scripts"
	// BotHomeSkills holds its skills, one folder each with a SKILL.md.
	BotHomeSkills = "skills"
	// BotHomeNotes holds the files it keeps: findings, drafts, data.
	BotHomeNotes = "notes"
	// BotHomeWork is scratch: downloads, clones, output; it may be cleared.
	BotHomeWork = "work"
	// BotHomeKind is what a bot home's marker names.
	BotHomeKind = "bot"
)

// BotHomeFolders are the folders every bot home has, in the order its guides
// list them.
var BotHomeFolders = []string{BotHomeScripts, BotHomeSkills, BotHomeNotes, BotHomeWork}

// BotHomeReadme is the README.md of a bot's home, for the person looking at
// the host's work folder: the folder is named by the bot's id, so this is how
// they tell whose it is.
func BotHomeReadme(bot string) string {
	return fmt.Sprintf(`# A bot's home

This folder belongs to the Oppenheimer bot %s. The commands it runs on
this host start here unless it names another folder, and what it writes
here is kept between its turns.

%s
Deleting this folder deletes what the bot kept on this host; the bot
itself, its chat and its memory are kept by Oppenheimer.
`, "`"+bot+"`", botHomeTable())
}

// BotHomeAgents is the AGENTS.md of a bot's home, for the bot: where its files
// go and what it must not touch.
func BotHomeAgents() string {
	return `# Your home on this host

This folder is yours and is kept between your turns. A command you run
without naming a folder starts here. Read what you kept before you write
it again: list ` + "`scripts/`" + ` and ` + "`skills/`" + ` first.

` + botHomeTable() + `
## Rules

- Write inside this folder, unless the person asked you to work in
  another one.
- A script you will run again goes in ` + "`scripts/`" + `, runnable, with a
  first comment line that says what it does and how to call it.
- Never write a secret (a key, a token, a password) into a file here.
- Leave ` + "`.oppenheimer/`" + ` as it is: it is how the runner knows this
  folder is yours. README.md and AGENTS.md are rewritten by the runner.
`
}

func botHomeTable() string {
	var b strings.Builder
	b.WriteString("| Folder | What goes in it |\n| --- | --- |\n")
	rows := map[string]string{
		BotHomeScripts: "Scripts written to do a job again: one per job, runnable",
		BotHomeSkills:  "Skills: one folder each, with a `SKILL.md` (what it is for, then the steps) and the scripts it uses",
		BotHomeNotes:   "Files kept to read again: findings, drafts, data",
		BotHomeWork:    "Scratch: downloads, clones, output. Anything here may be cleared",
	}
	for _, folder := range BotHomeFolders {
		fmt.Fprintf(&b, "| `%s/` | %s |\n", folder, rows[folder])
	}
	return b.String()
}
