package agenttrust

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"slices"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// zcodeSchemaVersion is the only `schemaVersion` of ZCode's personal provider
// file this runner edits (`provider-config-file-codec.ts`, ZCode 4.0.0). A
// later one is ZCode's to migrate, and is left alone.
const zcodeSchemaVersion = 1

// zcodeSelection is ZCode's `defaultModelSelection`, whose schema is strict
// (`@zcode/shared/model-selection`): a provider, a model, and the model's
// reasoning level.
type zcodeSelection struct {
	ProviderID string                `json:"providerId"`
	ModelID    string                `json:"modelId"`
	Options    *zcodeSelectionOption `json:"options,omitempty"`
}

type zcodeSelectionOption struct {
	ReasoningLevel string `json:"reasoningLevel,omitempty"`
}

// SetModel puts a launch's model in the agent's own settings file before it
// starts (domain.Launch.ModelSetting), for an agent that takes none on its
// command line. Best-effort, as Trust is: a file it cannot edit leaves the
// agent on the model it had, and is logged.
func (s *Store) SetModel(agent domain.Agent, setting domain.ModelSetting) error {
	if setting.File != "zcode" || s.zcodeProviders == "" {
		return nil
	}
	err := s.setZCodeModel(setting)
	if err != nil {
		s.logger.Warn("could not set ZCode's model; it starts on the one it had",
			slog.String("agent", string(agent)), slog.String("model", setting.Model), slog.Any("error", err))
	}
	return err
}

// setZCodeModel writes the model and its level into ZCode's
// `defaultModelSelection`, which a new ZCode starts from. The provider is the
// one already saved there: which plan serves a model is the person's sign-in,
// which the runner does not know, so with no provider saved yet (ZCode never
// set up, or no model ever picked) nothing is written and ZCode asks.
//
// Nor is anything written unless ZCode's own catalog says that provider
// serves the model (zcodeServes): the Start plan has no GLM-5.3 and a custom
// provider has its own models, and a selection naming a model its provider
// lacks would leave every ZCode on the host, a hand-started one included,
// asking for a model. Unproven, the host keeps the model it had.
//
// The level is the one chosen when the model offers it; else the one saved
// when the model offers that; else the model's last, which is the level
// ZCode itself picks unasked. ZCode refuses a selection without a level the
// model offers, so one is always written.
func (s *Store) setZCodeModel(setting domain.ModelSetting) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := readConfig(s.zcodeProviders)
	if err != nil || file.raw == nil {
		return err
	}
	var root map[string]json.RawMessage
	if err := json.Unmarshal(file.raw, &root); err != nil {
		return fmt.Errorf("%s: %w", file.path, err)
	}
	var version int
	if err := json.Unmarshal(root["schemaVersion"], &version); err != nil || version != zcodeSchemaVersion {
		return fmt.Errorf("%s: schemaVersion %s is not %d", file.path, root["schemaVersion"], zcodeSchemaVersion)
	}
	var config map[string]json.RawMessage
	if err := json.Unmarshal(root["config"], &config); err != nil || config == nil {
		return fmt.Errorf("%s: no config object", file.path)
	}
	saved, ok := config["defaultModelSelection"]
	if !ok {
		return nil
	}
	var selection zcodeSelection
	if err := json.Unmarshal(saved, &selection); err != nil {
		return fmt.Errorf("%s: defaultModelSelection: %w", file.path, err)
	}
	// The catalog is looked for beside the path ZCode was given, not a
	// symlink's target: ZCode itself writes it under its own `v2` folder.
	if selection.ProviderID == "" || !zcodeServes(s.zcodeProviders, config, selection.ProviderID, setting.Model) {
		return nil
	}
	savedLevel := ""
	if selection.Options != nil {
		savedLevel = selection.Options.ReasoningLevel
	}
	next := zcodeSelection{ProviderID: selection.ProviderID, ModelID: setting.Model}
	if level := zcodeLevel(setting, savedLevel); level != "" {
		next.Options = &zcodeSelectionOption{ReasoningLevel: level}
	}
	encoded, err := json.Marshal(next)
	if err != nil {
		return err
	}
	if bytes.Equal(compact(saved), encoded) {
		return nil
	}
	config["defaultModelSelection"] = encoded
	if root["config"], err = json.Marshal(config); err != nil {
		return err
	}
	data, err := json.MarshalIndent(root, "", "  ")
	if err != nil {
		return err
	}
	return file.write(append(data, '\n'))
}

// zcodeLevel is the reasoning level written with the model: the chosen one,
// the saved one, or the model's last, whichever the model offers first.
func zcodeLevel(setting domain.ModelSetting, saved string) string {
	switch {
	case setting.Level != "":
		return setting.Level
	case slices.Contains(setting.Levels, saved):
		return saved
	case len(setting.Levels) > 0:
		return setting.Levels[len(setting.Levels)-1]
	default:
		return ""
	}
}

// compact is raw JSON without its insignificant whitespace, so a selection
// ZCode wrote indented compares equal to the same one marshalled here.
func compact(raw json.RawMessage) []byte {
	var out bytes.Buffer
	if err := json.Compact(&out, raw); err != nil {
		return nil
	}
	return out.Bytes()
}

// zcodeBuiltinGlob finds ZCode's built-in provider catalog under its
// `v2` folder, as ZCode keeps it per platform, app version and endpoint
// (`runtime/provider/<platform>/<version>/<endpoint>/zcode-builtin.json`,
// `zcode-builtin-cache-paths.ts`, ZCode 4.0.0).
var zcodeBuiltinGlob = filepath.Join("runtime", "provider", "*", "*", "*", "zcode-builtin.json")

// zcodeServes reports whether ZCode lists model under provider: a plan
// provider's `builtinModelIds` in the built-in catalog ZCode last wrote
// beside the personal file, or a custom provider's `personalModelIds` in
// the personal file itself (its `config`). Anything it cannot read is no.
func zcodeServes(personal string, config map[string]json.RawMessage, provider, model string) bool {
	if slices.Contains(zcodeProviderModels(config["providerConfigRules"], provider, "personalModelIds"), model) {
		return true
	}
	builtin := newestFile(filepath.Join(filepath.Dir(personal), zcodeBuiltinGlob))
	if builtin == "" {
		return false
	}
	raw, err := os.ReadFile(builtin) //nolint:gosec // ZCode's own catalog, beside the file the runner was told of
	if err != nil {
		return false
	}
	var release struct {
		Config struct {
			ProviderConfigRules json.RawMessage `json:"providerConfigRules"`
		} `json:"config"`
	}
	if json.Unmarshal(raw, &release) != nil {
		return false
	}
	return slices.Contains(zcodeProviderModels(release.Config.ProviderConfigRules, provider, "builtinModelIds"), model)
}

// zcodeProviderModels is the model ids one provider's rule lists under key
// in its `config`, in a `providerConfigRules` object: `{"providerRules":
// [{"providerId", "config": {key: [...]}}]}`, the shape of both files.
func zcodeProviderModels(rules json.RawMessage, provider, key string) []string {
	var parsed struct {
		ProviderRules []map[string]json.RawMessage `json:"providerRules"`
	}
	if json.Unmarshal(rules, &parsed) != nil {
		return nil
	}
	for _, rule := range parsed.ProviderRules {
		var id string
		if json.Unmarshal(rule["providerId"], &id) != nil || id != provider {
			continue
		}
		var config map[string]json.RawMessage
		var ids []string
		if json.Unmarshal(rule["config"], &config) == nil {
			_ = json.Unmarshal(config[key], &ids)
		}
		return ids
	}
	return nil
}

// newestFile is the most recently written file pattern matches, "" for none:
// ZCode leaves one catalog per version it has run, and the newest is the one
// the ZCode now installed reads.
func newestFile(pattern string) string {
	matches, err := filepath.Glob(pattern)
	if err != nil {
		return ""
	}
	newest, newestAt := "", int64(0)
	for _, match := range matches {
		info, err := os.Stat(match)
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		if at := info.ModTime().UnixNano(); newest == "" || at > newestAt {
			newest, newestAt = match, at
		}
	}
	return newest
}
