package command

import (
	"flag"
	"fmt"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
)

// The headings of `runner help`.
const (
	sectionSetUp   = "Set up this machine"
	sectionSession = "Sessions"
	sectionAgents  = "Agents and tools"
	sectionConsole = "What the console may do here"
	sectionInside  = "From inside a session"
	sectionBot     = "From inside a bot's turn"
	sectionService = "Run by the service, git and agents"
)

// sections is their order, the one a person meets the commands in: pairing
// the machine, then working on it, then what agents and the service call on
// their own.
var sections = []string{
	sectionSetUp, sectionSession, sectionAgents, sectionConsole, sectionInside, sectionBot, sectionService,
}

// descriptionColumn is where a command's or a flag's description starts.
const descriptionColumn = 34

// listed is a command as `runner help` shows it.
type listed struct{ section, line, summary string }

// leaves is every command under i that help lists, in the tree's order.
func (i invocation) leaves(section string) []listed {
	var found []listed
	for _, c := range i.Subcommands {
		if c.Hidden {
			continue
		}
		under := section
		if c.Section != "" {
			under = c.Section
		}
		next := i.sub(c)
		if len(c.Subcommands) > 0 {
			found = append(found, next.leaves(under)...)
			continue
		}
		line := next.synopsis()
		if c.Name == i.Default && c.Usage == "" {
			line = i.path + " [" + c.Name + "]"
		}
		found = append(found, listed{under, line, c.Summary})
	}
	return found
}

// printHelp is `runner help` for the whole tree, and `--help` for a command
// in it. On a terminal the commands are the accent blue; anywhere else it is
// the same text, plain.
func (i invocation) printHelp(env Env) {
	look := cli.LookFor(env.Out)
	var b strings.Builder
	switch {
	case i.Name == "":
		look.Banner(env.Out, " "+look.Dim(env.Version), "the host agent: sessions on a machine you own, driven from the console")
		i.overview(&b, look)
	case len(i.Subcommands) > 0:
		b.WriteString(look.Bold("usage:") + " " + i.synopsis() + "\n\n")
		for _, entry := range i.leaves("") {
			writeEntry(&b, look, entry.line, entry.summary)
		}
	default:
		b.WriteString(look.Bold("usage:") + " " + i.synopsis() + "\n\n" + i.Summary + "\n")
		i.writeFlags(&b, look)
	}
	_, _ = fmt.Fprint(env.Out, b.String())
}

func (i invocation) overview(b *strings.Builder, look cli.Look) {
	if !look.Decorated() {
		b.WriteString("oppenheimer-runner — the host agent\n\n")
	}
	commands := i.leaves("")
	for _, section := range sections {
		b.WriteString(look.Bold(section) + "\n")
		for _, entry := range commands {
			if entry.section == section {
				writeEntry(b, look, entry.line, entry.summary)
			}
		}
		b.WriteString("\n")
	}
	b.WriteString("`" + i.path + " <command> --help` lists a command's flags.\n\n")
	b.WriteString(look.Bold("Exit codes") + "\n")
	b.WriteString("  0 ok, 1 failure, 2 usage, 3 auth, 4 forbidden, 5 not found, 6 unreachable,\n" +
		"  7 incomplete (uninstall erased the identity, but the host is still paired at the control plane)\n")
}

func (i invocation) writeFlags(b *strings.Builder, look cli.Look) {
	first := true
	i.flagSet().VisitAll(func(f *flag.Flag) {
		if first {
			b.WriteString("\n" + look.Bold("Flags") + "\n")
			first = false
		}
		value, what := flag.UnquoteUsage(f)
		if f.DefValue != "" && f.DefValue != "false" && f.DefValue != "0" {
			what += " (default " + f.DefValue + ")"
		}
		writeEntry(b, look, strings.TrimSpace("--"+f.Name+" "+value), what)
	})
}

// writeEntry sets what beside name, or under it when name is too long.
func writeEntry(b *strings.Builder, look cli.Look, name, what string) {
	lines := strings.Split(what, "\n")
	b.WriteString("  " + look.Accent(name))
	if width := len([]rune(name)); width <= descriptionColumn-4 {
		b.WriteString(strings.Repeat(" ", descriptionColumn-2-width) + lines[0])
		lines = lines[1:]
	}
	b.WriteString("\n")
	for _, line := range lines {
		b.WriteString(strings.Repeat(" ", descriptionColumn) + line + "\n")
	}
}
