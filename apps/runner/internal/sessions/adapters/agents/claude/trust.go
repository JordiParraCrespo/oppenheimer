package claude

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agenttrust/trust"
)

// State is what Claude Code keeps of the folders it has worked in.
type State struct {
	// config is its global state, `~/.claude.json`, or
	// `$CLAUDE_CONFIG_DIR/.claude.json` when that is set; with none Claude
	// Code asks.
	config string
	// projects is where it keeps each folder's conversations; empty leaves
	// them alone.
	projects string
	mu       sync.Mutex
}

var (
	_ trust.Truster             = (*State)(nil)
	_ trust.Forgetter           = (*State)(nil)
	_ trust.CloudSettingsKeeper = (*State)(nil)
)

// NewState is the state file at config, and the conversations under projects.
func NewState(config, projects string) *State { return &State{config: config, projects: projects} }

// Trust implements trust.Truster. It records dir as Claude Code keeps the answer, per folder, as
// `projects[<dir>].hasTrustDialogAccepted`; every other key in the file, and
// in that folder's entry, is Claude Code's and is written back untouched.
//
// When dir is a linked worktree, the repository it belongs to is marked too:
// Claude Code reads a worktree's own entry for the question itself, but the
// repository's entry before it lets the repository's `.claude/settings.json`
// pre-approve tools, and without it asks again, in a trusted folder, whether
// to "continue without these permissions".
//
// The file is written back as Claude Code writes it, two-space JSON; Go
// orders its keys, which Claude Code neither reads nor keeps, since it
// rewrites the whole file itself on every save.
func (s *State) Trust(dir string) error {
	if s.config == "" {
		return nil
	}
	dirs := trust.Folders(dir)
	return s.editProjects(func(projects map[string]map[string]json.RawMessage) bool {
		changed := false
		for _, dir := range dirs {
			project := projects[dir]
			if project == nil {
				project = map[string]json.RawMessage{}
			}
			var accepted bool
			if json.Unmarshal(project["hasTrustDialogAccepted"], &accepted) == nil && accepted {
				continue
			}
			project["hasTrustDialogAccepted"] = json.RawMessage("true")
			projects[dir] = project
			changed = true
		}
		return changed
	})
}

// editProjects lets change edit Claude Code's per-folder entries,
// `projects` in the state file, and writes them back when it reports a
// change. Trust and Forget are each one change to that map.
func (s *State) editProjects(change func(projects map[string]map[string]json.RawMessage) bool) error {
	return s.edit(func(root map[string]json.RawMessage) (bool, error) {
		projects := map[string]map[string]json.RawMessage{}
		if existing, ok := root["projects"]; ok {
			if err := json.Unmarshal(existing, &projects); err != nil {
				return false, err
			}
		}
		if projects == nil {
			projects = map[string]map[string]json.RawMessage{}
		}
		if !change(projects) {
			return false, nil
		}
		encoded, err := json.Marshal(projects)
		if err != nil {
			return false, err
		}
		root["projects"] = encoded
		return true, nil
	})
}

// Forget implements trust.Forgetter. It drops what Claude Code keeps about dir, a folder about to be removed
// that nothing will open again (a cloud start's scratch checkout): its entry
// in the state file, which Trust wrote, and the folder of conversations
// Claude Code may have kept for it under `projects/`. Without it every cloud
// start leaves one more of each behind. The repository's own entry, which
// Trust may also have written, is shared with the sessions that live there
// and is kept. A failure leaves only litter.
func (s *State) Forget(dir string) error {
	dir = trust.RealPath(dir)
	var failed error
	if s.config != "" {
		err := s.editProjects(func(projects map[string]map[string]json.RawMessage) bool {
			if _, ok := projects[dir]; !ok {
				return false
			}
			delete(projects, dir)
			return true
		})
		if err != nil {
			failed = fmt.Errorf("forget the folder in Claude Code's state: %w", err)
		}
	}
	if s.projects != "" {
		folder := filepath.Join(s.projects, projectFolder(dir))
		if err := os.RemoveAll(folder); err != nil {
			failed = errors.Join(failed, fmt.Errorf("remove Claude Code's conversations: %w", err))
		}
	}
	return failed
}

// cloudSettingsKey is where Claude Code (2.1.31x) keeps this machine's answer
// to "Use this machine's settings in cloud sessions?", which `claude --cloud`
// asks once before it creates a session: "forward" or "keep_local".
const cloudSettingsKey = "remoteHomeSettingsMode"

// KeepCloudSettingsLocal implements trust.CloudSettingsKeeper. It answers Claude Code's "use this machine's settings in
// cloud sessions?" with "No, keep them on this machine" when the person has
// not answered it, so a cloud start with nobody at the terminal is not held on
// the question. That answer is what cloud sessions did before the question
// existed: they keep their own defaults and nothing of the host's is sent. An
// answer already given, either one, is left as it is; `/config` changes it.
func (s *State) KeepCloudSettingsLocal() error {
	if s.config == "" {
		return nil
	}
	return s.edit(func(root map[string]json.RawMessage) (bool, error) {
		var mode string
		if json.Unmarshal(root[cloudSettingsKey], &mode) == nil && (mode == "forward" || mode == "keep_local") {
			return false, nil
		}
		root[cloudSettingsKey] = json.RawMessage(`"keep_local"`)
		return true, nil
	})
}

// edit reads Claude Code's state file, lets change edit its top-level keys,
// and writes it back when change reports a change. Every key change leaves
// alone is written back untouched.
func (s *State) edit(change func(root map[string]json.RawMessage) (bool, error)) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	file, err := trust.Read(s.config)
	if err != nil {
		return err
	}
	root := map[string]json.RawMessage{}
	if file.Raw != nil {
		if err := json.Unmarshal(file.Raw, &root); err != nil {
			return err
		}
	}
	// JSON `null` decodes to a nil map, and a write to one panics.
	if root == nil {
		root = map[string]json.RawMessage{}
	}
	changed, err := change(root)
	if err != nil || !changed {
		return err
	}
	out, err := json.MarshalIndent(root, "", "  ")
	if err != nil {
		return err
	}
	return file.Write(out)
}
