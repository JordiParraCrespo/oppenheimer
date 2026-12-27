package cli

import (
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// sessionEnviron is everything a session's tmux environment holds, and writes
// the session's note, which names the same device.
func (a *App) sessionEnviron(session sessionsdomain.Session) map[string]string {
	env := sessionEnv(a.Paths, session)
	// Its account's own agent homes, if it was made on them.
	if session.OwnHomes {
		maps.Copy(env, a.Homes.Env(session.Owner))
	}
	// Its commits are signed as its creator, in its account.
	maps.Copy(env, session.GitAuthor.Env())
	pinned, device := pinDevice(a.Devices.Service, session)
	maps.Copy(env, pinned)
	writeSessionNote(session, a.Ports.Service != nil, device)
	return env
}

// sessionEnv is a session's tmux environment. A worktree session's git asks
// the runner's credential helper for the session's own token; a folder
// session's folder is the person's, so its git keeps the person's own
// credentials and is told nothing.
func sessionEnv(paths layout.Paths, session sessionsdomain.Session) map[string]string {
	env := map[string]string{
		"OPPENHEIMER_SESSION": session.ID,
		"OPPENHEIMER_SOCKET":  paths.Socket(),
	}
	// A child's own commands (`runner sessions report`) find its parent.
	if session.Parent != "" {
		env["OPPENHEIMER_PARENT"] = session.Parent
	}
	if session.Place == sessionsdomain.PlaceFolder {
		return env
	}
	// The first checkout's repository, also for a session over several: the
	// one the session is named by and its agent was asked to start in.
	env["OPPENHEIMER_REPO"] = session.Repo
	for key, value := range shellCredentialHelper(paths, len(session.More) > 0) {
		env[key] = value
	}
	return env
}

// WithInstallBins is path with every catalog installer's directory under
// home appended, each once. Appended, not prepended: a CLI the person
// installed their own way, earlier on PATH, keeps winning over one the runner
// put in `~/.local/bin`.
func WithInstallBins(path, home string) string {
	entries := filepath.SplitList(path)
	for _, bin := range hostdomain.InstallBins() {
		dir := filepath.Join(home, bin)
		if !slices.Contains(entries, dir) {
			entries = append(entries, dir)
		}
	}
	return strings.Join(entries, string(os.PathListSeparator))
}

// WithDir is path with dir appended, once.
func WithDir(path, dir string) string {
	entries := filepath.SplitList(path)
	if slices.Contains(entries, dir) {
		return path
	}
	return strings.Join(append(entries, dir), string(os.PathListSeparator))
}

// ServicePATH is the installer's PATH as the service should carry it: only
// absolute entries, each once. An empty entry or a relative one (`.`, `bin`)
// means "the current directory" to a shell, and the service's current
// directory is the user's home — so a PATH with one would let a file dropped
// there shadow git or tmux for every session. It is dropped rather than
// resolved, because what it meant at install is not what it would mean later.
func ServicePATH(path string) string {
	seen := map[string]bool{}
	var kept []string
	for _, entry := range filepath.SplitList(path) {
		if entry == "" || !filepath.IsAbs(entry) || seen[entry] {
			continue
		}
		seen[entry] = true
		kept = append(kept, entry)
	}
	return strings.Join(kept, string(os.PathListSeparator))
}

// utf8Locale keeps a locale that already names UTF-8 and otherwise answers one
// that does. An installer run from a terminal usually has a good value; a
// package manager's post-install hook often has none, and "no locale" is the
// case that has to come out right.
func utf8Locale(current string) string {
	if strings.Contains(strings.ToUpper(current), "UTF-8") ||
		strings.Contains(strings.ToUpper(current), "UTF8") {
		return current
	}
	return "C.UTF-8"
}

// shellCredentialHelper is git configuration, as environment, that points the
// git in a session's shell at the runner's helper for GitHub. The store is
// blobless, so a `git log -p` or `blame` there fetches contents the checkout
// never needed, and needs the session's token as much as a push does.
// Configuration from the environment is read after every file, so a helper the
// person set up is still asked first.
//
// The helper is the service's `current` link, not this binary: a session
// outlives an update, and the version it was created under may be gone.
//
// A session over several repositories also has git send the repository's
// path (`credential.useHttpPath`), which is how the helper tells whose token
// a fetch wants. A session of one does not: its helper needs no path, and the
// setting would reach the person's own helpers for GitHub too.
func shellCredentialHelper(paths layout.Paths, byPath bool) map[string]string {
	helper := credentialHelper()
	if _, err := os.Stat(paths.Current()); err == nil {
		helper = paths.Current() + " credential-helper"
	}
	if helper == "" {
		return nil
	}
	env := map[string]string{
		"GIT_CONFIG_COUNT":   "1",
		"GIT_CONFIG_KEY_0":   "credential.https://github.com.helper",
		"GIT_CONFIG_VALUE_0": helper,
	}
	if byPath {
		env["GIT_CONFIG_COUNT"] = "2"
		env["GIT_CONFIG_KEY_1"] = "credential.https://github.com.useHttpPath"
		env["GIT_CONFIG_VALUE_1"] = "true"
	}
	return env
}

// credentialHelper is the command git calls for a password: this binary's own
// subcommand, resolved to an absolute path so git finds it whatever PATH a
// session's shell ends up with.
func credentialHelper() string {
	executable, err := os.Executable()
	if err != nil {
		return ""
	}
	return executable + " credential-helper"
}
