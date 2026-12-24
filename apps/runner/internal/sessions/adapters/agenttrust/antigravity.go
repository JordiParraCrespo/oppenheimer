package agenttrust

import (
	"encoding/json"
	"slices"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agenttrust/trust"
)

// trustAntigravity adds dir, as given and with symlinks resolved, to
// `trustedWorkspaces` in agy's settings.json, the list agy itself appends to
// when "Do you trust the contents of this project?" is answered yes. Every
// other key in the file is the person's and is written back untouched; a file
// that does not parse is left alone.
func (s *Store) trustAntigravity(dir string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	file, err := trust.Read(s.antigravitySettings)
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
	var trusted []string
	if existing, ok := root["trustedWorkspaces"]; ok {
		if err := json.Unmarshal(existing, &trusted); err != nil {
			return err
		}
	}
	changed := false
	for _, folder := range []string{dir, trust.RealPath(dir)} {
		if !slices.Contains(trusted, folder) {
			trusted = append(trusted, folder)
			changed = true
		}
	}
	if !changed {
		return nil
	}
	encoded, err := json.Marshal(trusted)
	if err != nil {
		return err
	}
	root["trustedWorkspaces"] = encoded
	out, err := json.MarshalIndent(root, "", "  ")
	if err != nil {
		return err
	}
	return file.Write(out)
}
