package domain

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"
)

// A bot’s home: the folder its turns run in, laid out
// the same for every bot, under git whose directory is the runner's.

// BotHomeWriter is who writes an entry of a home.
type BotHomeWriter int

const (
	// RunnerWrites: the runner writes it, from the API's bytes or its own,
	// and puts it back after a turn; the bot reads it and never keeps an edit.
	RunnerWrites BotHomeWriter = iota
	// HomeOwns: the home's own, written by the bot or the person, kept as is.
	HomeOwns
)

// BotHomeEntry is one row of the table of who writes what (BotHomeEntries).
type BotHomeEntry struct {
	// Path is relative to the home; a trailing slash names a folder.
	Path   string
	Writer BotHomeWriter
	// InGit says whether commits keep it; the rest is excluded.
	InGit bool
}

// BotHomeEntries is the one table of who writes what in a home. The layout
// made at each prepare, what git keeps and what is put back after a turn
// all read it, so a new entry is one row here.
var BotHomeEntries = []BotHomeEntry{
	{Path: "README.md", Writer: RunnerWrites},
	{Path: ".oppenheimer/", Writer: RunnerWrites},
	{Path: "AGENTS.md", Writer: RunnerWrites},
	{Path: "CLAUDE.md", Writer: RunnerWrites},
	{Path: "USER.md", Writer: RunnerWrites},
	{Path: ".claude/", Writer: RunnerWrites},
	{Path: ".agents/", Writer: RunnerWrites},
	{Path: "inbox/", Writer: RunnerWrites},
	{Path: "SOUL.md", Writer: HomeOwns, InGit: true},
	{Path: "INSTRUCTIONS.md", Writer: HomeOwns, InGit: true},
	{Path: "MEMORY.md", Writer: HomeOwns, InGit: true},
	{Path: "memory/", Writer: HomeOwns, InGit: true},
	{Path: "journal/", Writer: HomeOwns, InGit: true},
	{Path: "skills/", Writer: HomeOwns, InGit: true},
	{Path: "projects/", Writer: HomeOwns, InGit: true},
	{Path: "bin/", Writer: HomeOwns, InGit: true},
	{Path: "state/", Writer: HomeOwns, InGit: true},
	{Path: "envs.noindex/", Writer: HomeOwns},
	{Path: "files/", Writer: HomeOwns},
	{Path: "scratch.noindex/", Writer: HomeOwns},
}

// BotHomeDocuments are the bot's own documents, written once and then the
// home's: seeded from Oppenheimer when it has words for them, empty otherwise.
var BotHomeDocuments = []string{"SOUL.md", "INSTRUCTIONS.md", "MEMORY.md"}

// BotHomeFolders are the folders every home has, made at each prepare.
func BotHomeFolders() []string {
	var folders []string
	for _, entry := range BotHomeEntries {
		if strings.HasSuffix(entry.Path, "/") && !strings.HasPrefix(entry.Path, ".") {
			folders = append(folders, strings.TrimSuffix(entry.Path, "/"))
		}
	}
	return append(folders, ".oppenheimer", ".claude/skills", ".agents/skills")
}

// BotHomeGitExclude is the home's `info/exclude`: every entry git does not
// keep, and anything at the top the table does not name, so a stray file a
// bot drops beside its documents is kept only once it is filed.
func BotHomeGitExclude() string {
	var b strings.Builder
	b.WriteString("# Written by the runner from its table of who writes what; edits are put back.\n")
	b.WriteString("/*\n")
	for _, entry := range BotHomeEntries {
		if entry.InGit {
			fmt.Fprintf(&b, "!/%s\n", entry.Path)
		}
	}
	b.WriteString("__pycache__/\n.venv/\nnode_modules/\n.DS_Store\n")
	return b.String()
}

// BotHomeRewrittenHeader opens every file the runner rewrites, so the bot
// reading it knows an edit will not last.
const BotHomeRewrittenHeader = "<!-- Rewritten by Oppenheimer before every turn: an edit here does not last. -->\n"

// BotHomeIdentity is who a home belongs to.
type BotHomeIdentity struct {
	ID, Name, WorkspaceID string
}

// BotHomeFiles is what a turn brings for the home: the rewritten files'
// bytes, and the documents a new home starts with.
type BotHomeFiles struct {
	Bot      BotHomeIdentity
	Manual   string
	UserFile string
	// Seeds are written only where the home has no such file yet.
	Seeds map[string]string
	// TurnID names the commit the turn's changes make.
	TurnID string
}

// BotHomeRewritten are the files the runner writes before a turn and puts
// back after it, by path in the home.
func (f BotHomeFiles) BotHomeRewritten() map[string]string {
	return map[string]string{
		"AGENTS.md": BotHomeRewrittenHeader + f.Manual,
		"USER.md":   BotHomeRewrittenHeader + f.UserFile,
		"README.md": botHomeReadme(f.Bot),
	}
}

func botHomeReadme(bot BotHomeIdentity) string {
	return BotHomeRewrittenHeader + fmt.Sprintf(`# %s's home

This folder is the home of the Oppenheimer bot %s (%s): its computer, where each of its turns runs.

- `+"`AGENTS.md`"+` is its manual, `+"`USER.md`"+` what it knows of you; both are rewritten before every turn.
- `+"`SOUL.md`"+`, `+"`INSTRUCTIONS.md`"+`, `+"`MEMORY.md`"+`, `+"`memory/`"+`, `+"`journal/`"+`, `+"`skills/`"+`, `+"`projects/`"+`, `+"`bin/`"+` and `+"`state/`"+` are its own, kept in git by the runner after every turn.
- `+"`files/`"+` holds what it made for you; `+"`inbox/`"+` what was sent to it; `+"`scratch.noindex/`"+` and `+"`envs.noindex/`"+` are throwaway.
`, nameOr(bot), nameOr(bot), bot.ID)
}

func nameOr(bot BotHomeIdentity) string {
	if strings.TrimSpace(bot.Name) == "" {
		return "a bot"
	}
	return bot.Name
}

// BotHomeMeta is `.oppenheimer/meta.json`.
func BotHomeMeta(bot BotHomeIdentity, createdAt time.Time) ([]byte, error) {
	return json.MarshalIndent(map[string]string{
		"kind": "bot", "id": bot.ID, "name": bot.Name, "workspace": bot.WorkspaceID,
		"createdAt": createdAt.UTC().Format(time.RFC3339),
	}, "", "  ")
}

// BotsReadme is `bots/README.md`: the bots whose homes are on this host,
// name to folder.
func BotsReadme(homes map[string]string) string {
	var b strings.Builder
	b.WriteString(BotHomeRewrittenHeader)
	b.WriteString("# Bots on this host\n\nEach folder is one Oppenheimer bot's home, named by its id.\n\n| Bot | Folder |\n|-----|--------|\n")
	folders := make([]string, 0, len(homes))
	for folder := range homes {
		folders = append(folders, folder)
	}
	sort.Strings(folders)
	for _, folder := range folders {
		fmt.Fprintf(&b, "| %s | `%s/` |\n", homes[folder], folder)
	}
	return b.String()
}

// BotsAgents is `bots/AGENTS.md`, for an agent that opens the folder above
// the homes.
const BotsAgents = BotHomeRewrittenHeader + "Each folder here is one Oppenheimer bot's home. Work inside the home you were started in; another bot's home is not yours to edit.\n"

// BotHomeCommitMessage names a turn's commit.
func BotHomeCommitMessage(turnID string) string {
	if turnID == "" {
		return "turn"
	}
	return "turn " + turnID
}

// BotHomeDocumentMax is the most bytes of a document a backup carries; a
// larger one is left out, not cut.
const BotHomeDocumentMax = 32_768

// BotHomeBackupEntriesMax is the most files a backup lists.
const BotHomeBackupEntriesMax = 2_000

// BotHomeBackupPathMax is the longest path a listing names (the protocol's
// cap); a deeper file is left out of it.
const BotHomeBackupPathMax = 512

// BotHomeBackupListingBytes bounds the listing's paths together, so a
// backup with its three documents stays well within one link frame.
const BotHomeBackupListingBytes = 192 * 1024

// BotHomeSettingsFiles are the documents Settings writes into a home.
var BotHomeSettingsFiles = []string{"SOUL.md", "INSTRUCTIONS.md"}

// BotHomeBackup is what a home holds after a commit: its documents whole,
// and the files git keeps and its deliverables as a listing.
type BotHomeBackup struct {
	Bot, Commit, Step string
	// Documents are by key: soul, instructions, memory.
	Documents map[string]string
	Entries   []BotHomeFileEntry
}

// BotHomeFileEntry is one file of a home, relative to it.
type BotHomeFileEntry struct {
	Path  string
	Bytes int64
}

// BotHomeBackupDocuments maps each document's key in a backup to its file.
var BotHomeBackupDocuments = map[string]string{
	"soul": "SOUL.md", "instructions": "INSTRUCTIONS.md", "memory": "MEMORY.md",
}

// BotHomeListed are the folders a backup lists: what git keeps, and the
// deliverables in files/.
func BotHomeListed() []string {
	var folders []string
	for _, entry := range BotHomeEntries {
		if entry.InGit && strings.HasSuffix(entry.Path, "/") {
			folders = append(folders, strings.TrimSuffix(entry.Path, "/"))
		}
	}
	return append(folders, "files")
}

// BotHomeSettingsMessage is the commit message of a write from Settings.
func BotHomeSettingsMessage(step string) string {
	return "settings " + step
}
