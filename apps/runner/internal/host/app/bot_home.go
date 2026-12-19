package app

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// prepareHome lays out a bot’s home before its turn:
// its folders, the files the runner writes, the documents a new home starts
// with, the skill links, and its git. It is safe to run on every turn: the
// home's own entries are never touched once they exist.
func (s *Service) prepareHome(ctx context.Context, dir string, files domain.BotHomeFiles) error {
	if _, err := os.Stat(filepath.Join(dir, ".oppenheimer", "meta.json")); errors.Is(err, fs.ErrNotExist) {
		if err := fileCommandsLeftovers(dir); err != nil {
			return err
		}
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	if err := s.restoreHome(ctx, dir); err != nil {
		return fmt.Errorf("restore the home from its last host: %w", err)
	}
	if err := resetRunnerFolders(dir); err != nil {
		return err
	}
	for _, folder := range domain.BotHomeFolders() {
		if err := os.MkdirAll(filepath.Join(dir, folder), 0o700); err != nil {
			return err
		}
	}
	if err := writeRewritten(dir, files); err != nil {
		return err
	}
	if err := linkManual(dir); err != nil {
		return err
	}
	for name, content := range files.Seeds {
		if err := writeIfMissing(filepath.Join(dir, name), content); err != nil {
			return err
		}
	}
	// A document with nothing to seed is still there, empty: the manual
	// reads an empty INSTRUCTIONS.md as "ask what the job is".
	for _, name := range domain.BotHomeDocuments {
		if err := writeIfMissing(filepath.Join(dir, name), ""); err != nil {
			return err
		}
	}
	if err := writeMeta(dir, files.Bot); err != nil {
		return err
	}
	if err := linkSkills(dir); err != nil {
		return err
	}
	if err := s.writeBotsIndex(dir, files.Bot); err != nil {
		return err
	}
	if s.homeRepo == nil {
		return nil
	}
	return s.homeRepo.Init(ctx, s.homeGitDir(filepath.Base(dir)), dir, domain.BotHomeGitExclude())
}

// finishHome puts back what the runner owns and commits what the turn
// changed, answering the commit ("" when nothing changed). A failure here is
// the runner's, not the turn's: the turn already ran, so it is returned for
// the log and the turn still ends.
func (s *Service) finishHome(ctx context.Context, dir string, files domain.BotHomeFiles) (string, error) {
	errs := []error{writeRewritten(dir, files), linkManual(dir)}
	if err := resetRunnerFolders(dir); err != nil {
		errs = append(errs, err)
	} else {
		errs = append(errs, linkSkills(dir))
	}
	commit := ""
	if s.homeRepo != nil {
		var err error
		commit, err = s.homeRepo.Commit(ctx, s.homeGitDir(filepath.Base(dir)), dir, domain.BotHomeCommitMessage(files.TurnID))
		errs = append(errs, err)
	}
	return commit, errors.Join(errs...)
}

// homeBackup reads what a home holds for its backup: each document whole
// (one past the cap, or not text, is left out), and a listing of the folders
// BotHomeListed names, walked without following a link.
func homeBackup(dir, bot, commit, step string) *domain.BotHomeBackup {
	backup := &domain.BotHomeBackup{Bot: bot, Commit: commit, Step: step, Documents: map[string]string{}}
	for key, name := range domain.BotHomeBackupDocuments {
		if body, ok := readDocument(filepath.Join(dir, name)); ok {
			backup.Documents[key] = body
		}
	}
	listed := 0
	for _, folder := range domain.BotHomeListed() {
		root := filepath.Join(dir, folder)
		_ = filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
			if err != nil || len(backup.Entries) >= domain.BotHomeBackupEntriesMax || listed >= domain.BotHomeBackupListingBytes {
				return filepath.SkipDir
			}
			if entry.IsDir() {
				switch entry.Name() {
				case ".venv", "node_modules", "__pycache__", ".git":
					return filepath.SkipDir
				}
				return nil
			}
			if info, infoErr := entry.Info(); infoErr == nil && info.Mode().IsRegular() {
				if rel, relErr := filepath.Rel(dir, path); relErr == nil && len(rel) <= domain.BotHomeBackupPathMax && utf8.ValidString(rel) {
					listed += len(rel) + 32
					backup.Entries = append(backup.Entries, domain.BotHomeFileEntry{Path: filepath.ToSlash(rel), Bytes: info.Size()})
				}
			}
			return nil
		})
	}
	return backup
}

// readDocument reads one of the home's documents for the backup: a regular
// file, opened without following a link and read no further than the cap,
// UTF-8 with no control character but tab and line ends. Anything else is
// left out, so the backup stays text the control plane can store and its
// frame stays within the link's.
func readDocument(path string) (string, bool) {
	file, err := os.OpenFile(path, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0) //nolint:gosec // one of the home's documents, never through a link
	if err != nil {
		return "", false
	}
	defer func() { _ = file.Close() }()
	if info, err := file.Stat(); err != nil || !info.Mode().IsRegular() {
		return "", false
	}
	body, err := io.ReadAll(io.LimitReader(file, domain.BotHomeDocumentMax+1))
	if err != nil || len(body) > domain.BotHomeDocumentMax || !utf8.Valid(body) {
		return "", false
	}
	for _, r := range string(body) {
		if r < 0x20 && r != '\t' && r != '\n' && r != '\r' {
			return "", false
		}
	}
	return string(body), true
}

// homeCommitWait bounds a commit after a write: the control plane stops
// waiting for the answer soon after.
const homeCommitWait = 10 * time.Second

// WriteHomeFile writes one of a bot's documents into its home from Settings
// (`bot.home.write`), as a step of its own: it waits for a turn running in
// that home to end, or for ctx, writes the file, commits it as
// `settings <step>` and answers the commit with the home's backup. A home
// not laid out yet is ErrBotHomeMissing: its first turn seeds the file.
func (s *Service) WriteHomeFile(ctx context.Context, home, bot, file, content, base, step string) (string, *domain.BotHomeBackup, error) {
	if s.workspace == "" {
		return "", nil, domain.ErrBotTurnFolder.WithDetail("this runner has no workspaces folder")
	}
	if err := domain.CheckExecHome(home); err != nil {
		return "", nil, domain.ErrBotTurnFolder.WithDetail("%v", err).WithCause(err)
	}
	if !slices.Contains(domain.BotHomeSettingsFiles, file) {
		return "", nil, domain.ErrBotTurnFolder.WithDetail("%s is not a document Settings writes", file)
	}
	dir := filepath.Join(s.workspace, domain.BotsDir, home)
	if !homeLaidOut(dir) {
		return "", nil, domain.ErrBotHomeMissing
	}
	if err := s.waitForHome(ctx, home); err != nil {
		return "", nil, domain.ErrBotTurnBusy.WithDetail("the bot is still working; save again when its turn ends").WithCause(err)
	}
	defer s.releaseTurn(home)
	// Looked at again now that no turn can change it: one could have swapped
	// the home for a link while the write waited.
	if !homeLaidOut(dir) {
		return "", nil, domain.ErrBotHomeMissing
	}
	path := filepath.Join(dir, file)
	current, readable := readDocument(path)
	if _, err := os.Lstat(path); errors.Is(err, fs.ErrNotExist) {
		current, readable = "", true
	}
	if !readable || current != base {
		return "", nil, domain.ErrBotHomeChanged.WithDetail(
			"%s on the host is not what Settings showed: the bot changed it; reload and save again", file)
	}
	if err := writeFile(path, content); err != nil {
		return "", nil, domain.ErrBotTurnFolder.WithDetail("write %s: %v", file, err).WithCause(err)
	}
	if s.homeRepo == nil {
		return "", nil, nil
	}
	commitCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), homeCommitWait)
	defer cancel()
	commit, err := s.homeRepo.Commit(commitCtx, s.homeGitDir(home), dir, domain.BotHomeSettingsMessage(step))
	if err != nil {
		return "", nil, domain.ErrBotTurnFolder.WithDetail("commit %s: %v", file, err).WithCause(err)
	}
	if commit == "" {
		return "", nil, nil
	}
	s.keepHome(home)
	return commit, homeBackup(dir, bot, commit, domain.BotHomeSettingsMessage(step)), nil
}

// homeLaidOut says whether a home is there, as real folders: `bots/`, the
// home and its `.oppenheimer/`.
func homeLaidOut(dir string) bool {
	for _, path := range []string{filepath.Dir(dir), dir, filepath.Join(dir, ".oppenheimer")} {
		if info, err := os.Lstat(path); err != nil || !info.IsDir() {
			return false
		}
	}
	return true
}

// homeWaitEvery is how often a write from Settings looks again for the end
// of the turn it waits for.
const homeWaitEvery = 250 * time.Millisecond

// waitForHome claims the home as soon as no turn holds it, or gives up with
// ctx.
func (s *Service) waitForHome(ctx context.Context, home string) error {
	for !s.claimTurn(home) {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(homeWaitEvery):
		}
	}
	return nil
}

// fileCommandsLeftovers moves what the bot's commands left in the folder
// before it was a home into `files/from-commands/`, so a new home starts with
// only the table's entries at its top.
func fileCommandsLeftovers(dir string) error {
	entries, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	named := map[string]bool{}
	for _, entry := range domain.BotHomeEntries {
		named[strings.TrimSuffix(entry.Path, "/")] = true
	}
	dest := filepath.Join(dir, "files", "from-commands")
	for _, entry := range entries {
		if named[entry.Name()] {
			continue
		}
		// A link at files/ or files/from-commands/ would carry the
		// leftovers out of the home.
		for _, folder := range []string{filepath.Join(dir, "files"), dest} {
			if err := realFolder(folder); err != nil {
				return err
			}
		}
		to, err := freeName(dest, entry.Name())
		if err != nil {
			return err
		}
		if err := os.Rename(filepath.Join(dir, entry.Name()), to); err != nil {
			return err
		}
	}
	return nil
}

// realFolder makes path a folder of its own: a link or a file there is
// taken away, never followed.
func realFolder(path string) error {
	if info, err := os.Lstat(path); err == nil && !info.IsDir() {
		if err := os.Remove(path); err != nil {
			return err
		}
	} else if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return os.MkdirAll(path, 0o700)
}

// resetRunnerFolders empties `.claude/` and `.agents/` and makes
// `.oppenheimer/` a real folder, before anything is written under them. A turn
// may leave settings or hooks there that would run in every later turn, or
// turn one into a link: nothing below follows it out of the home, because
// RemoveAll and Remove take a link away, not what it points at.
func resetRunnerFolders(dir string) error {
	for _, name := range []string{".claude", ".agents"} {
		if err := os.RemoveAll(filepath.Join(dir, name)); err != nil {
			return err
		}
		if err := os.MkdirAll(filepath.Join(dir, name, "skills"), 0o700); err != nil {
			return err
		}
	}
	return realFolder(filepath.Join(dir, ".oppenheimer"))
}

// freeNameTries bounds the search for a free name, so a folder that answers
// every name with an error cannot hold a turn for ever.
const freeNameTries = 1_000

// freeName is name in dir, or name with a number when that is taken, so a
// second filing never lands on the first.
func freeName(dir, name string) (string, error) {
	path := filepath.Join(dir, name)
	for n := 2; n < freeNameTries; n++ {
		_, err := os.Lstat(path)
		if errors.Is(err, fs.ErrNotExist) {
			return path, nil
		}
		if err != nil {
			return "", err
		}
		path = filepath.Join(dir, fmt.Sprintf("%s.%d", name, n))
	}
	return "", fmt.Errorf("no free name for %s in %s", name, dir)
}

func (s *Service) homeGitDir(home string) string {
	return filepath.Join(s.botState, home, "git")
}

func writeRewritten(dir string, files domain.BotHomeFiles) error {
	for name, content := range files.BotHomeRewritten() {
		if err := writeFile(filepath.Join(dir, name), content); err != nil {
			return err
		}
	}
	return nil
}

// linkManual makes `CLAUDE.md` a link to `AGENTS.md`, so Claude Code reads
// the same manual, whatever a turn left there.
func linkManual(dir string) error {
	path := filepath.Join(dir, "CLAUDE.md")
	if target, err := os.Readlink(path); err == nil && target == "AGENTS.md" {
		return nil
	}
	if err := os.RemoveAll(path); err != nil {
		return err
	}
	return os.Symlink("AGENTS.md", path)
}

// linkSkills links each skill in `skills/` into the folder Claude Code reads
// skills from, and removes links whose skill is gone.
func linkSkills(dir string) error {
	links := filepath.Join(dir, ".claude", "skills")
	if err := os.MkdirAll(links, 0o700); err != nil {
		return err
	}
	existing, err := os.ReadDir(links)
	if err != nil {
		return err
	}
	for _, entry := range existing {
		path := filepath.Join(links, entry.Name())
		if _, err := os.Stat(path); errors.Is(err, fs.ErrNotExist) || entry.Type()&fs.ModeSymlink == 0 {
			if err := os.RemoveAll(path); err != nil {
				return err
			}
		}
	}
	skills, err := os.ReadDir(filepath.Join(dir, "skills"))
	if err != nil {
		return err
	}
	for _, skill := range skills {
		if !skill.IsDir() {
			continue
		}
		path := filepath.Join(links, skill.Name())
		if _, err := os.Lstat(path); err == nil {
			continue
		}
		if err := os.Symlink(filepath.Join("..", "..", "skills", skill.Name()), path); err != nil {
			return err
		}
	}
	return nil
}

func writeMeta(dir string, bot domain.BotHomeIdentity) error {
	path := filepath.Join(dir, ".oppenheimer", "meta.json")
	if _, err := os.Stat(path); err == nil {
		return nil
	}
	meta, err := domain.BotHomeMeta(bot, time.Now())
	if err != nil {
		return err
	}
	return writeFile(path, string(meta))
}

// writeBotsIndex keeps `bots/README.md`, the homes on this host by name, and
// `bots/AGENTS.md`.
func (s *Service) writeBotsIndex(dir string, bot domain.BotHomeIdentity) error {
	bots := filepath.Dir(dir)
	s.turningMu.Lock()
	defer s.turningMu.Unlock()
	if s.homeNames == nil {
		s.homeNames = map[string]string{}
	}
	s.homeNames[filepath.Base(dir)] = bot.Name
	names := map[string]string{}
	entries, err := os.ReadDir(bots)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if entry.IsDir() {
			names[entry.Name()] = entry.Name()
			if name, ok := s.homeNames[entry.Name()]; ok && name != "" {
				names[entry.Name()] = name
			}
		}
	}
	if err := writeFile(filepath.Join(bots, "README.md"), domain.BotsReadme(names)); err != nil {
		return err
	}
	return writeFile(filepath.Join(bots, "AGENTS.md"), domain.BotsAgents)
}

func writeIfMissing(path, content string) error {
	if _, err := os.Lstat(path); err == nil {
		return nil
	} else if !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return writeFile(path, content)
}

// writeFile writes atomically, so a turn starting never reads half a file.
func writeFile(path, content string) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".write-*")
	if err != nil {
		return err
	}
	if _, err := tmp.WriteString(content); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmp.Name())
		return err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmp.Name())
		return err
	}
	if err := os.Chmod(tmp.Name(), 0o600); err != nil {
		_ = os.Remove(tmp.Name())
		return err
	}
	if info, err := os.Lstat(path); err == nil && info.IsDir() {
		if err := os.RemoveAll(path); err != nil {
			_ = os.Remove(tmp.Name())
			return err
		}
	}
	return os.Rename(tmp.Name(), path)
}

// homeEnv is the environment a bot's turn and its jobs run with: who the bot
// is, the runner's socket, and `opp` before the home's own `bin/` on PATH.
func (s *Service) homeEnv(base []string, dir, home, bot, turn string) []string {
	env := domain.WithHomeBin(slices.Clone(base), dir)
	if opp := s.oppDir(home); opp != "" {
		env = withPathBefore(env, opp, dir+"/bin")
	}
	return append(env,
		"OPPENHEIMER_BOT="+home, "OPPENHEIMER_BOT_ID="+bot, "OPPENHEIMER_BOT_TURN="+turn,
		"OPPENHEIMER_SOCKET="+s.socket)
}

// oppDir writes the `opp` command for a bot, a line that calls this runner's
// `bot` subcommand, on the runner's side of the home, and answers its folder;
// "" when this runner cannot.
func (s *Service) oppDir(home string) string {
	if s.runner == "" || s.botState == "" {
		return ""
	}
	dir := filepath.Join(s.botState, home, "bin")
	if err := privateDir(dir); err != nil {
		return ""
	}
	script := "#!/bin/sh\n# opp: this bot's commands on its host (`opp job --help`).\nexec " + shellQuote(s.runner) + " bot \"$@\"\n"
	path := filepath.Join(dir, "opp")
	if current, err := os.ReadFile(path); err == nil && string(current) == script { //nolint:gosec // the shim, under the runner's own state
		return dir
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, []byte(script), 0o700); err != nil { //nolint:gosec // an executable only the runner's account reads
		return ""
	}
	if err := os.Rename(tmp, path); err != nil {
		return ""
	}
	return dir
}

// withPathBefore puts folder on PATH just before before, or at its end.
func withPathBefore(env []string, folder, before string) []string {
	for i, entry := range env {
		value, ok := strings.CutPrefix(entry, "PATH=")
		if !ok {
			continue
		}
		parts := strings.Split(value, ":")
		if at := slices.Index(parts, before); at >= 0 {
			parts = slices.Insert(parts, at, folder)
		} else {
			parts = append(parts, folder)
		}
		env[i] = "PATH=" + strings.Join(parts, ":")
		return env
	}
	return env
}

func shellQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}
