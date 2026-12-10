package agentmodel_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agentmodel"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A provider file as ZCode 4.0.0 writes it (`encodeProviderConfigFile`), on a
// Z.ai Coding Plan sign-in, with a custom provider beside it.
const zcodeFile = `{
  "schemaVersion": 1,
  "config": {
    "providerOrder": ["account:zai-individual-coding-plan", "example"],
    "providerConfigRules": {"providerRules": [{"providerId": "example", "config": {"personalModelIds": ["example-model"]}}]},
    "modelConfigRules": {"providerModelRules": [], "manualProviderModelRules": []},
    "defaultModelSelection": {
      "providerId": "account:zai-individual-coding-plan",
      "modelId": "GLM-5.3-Flash",
      "options": {"reasoningLevel": "high"}
    }
  }
}
`

func zcodeSetting(model, level string, levels ...string) domain.ModelSetting {
	return domain.ModelSetting{File: "zcode", Model: model, Level: level, Levels: levels}
}

// zcodeBuiltin is the part of ZCode 4.0.0's built-in provider catalog the
// runner reads: which models each plan provider serves.
const zcodeBuiltin = `{"schemaVersion": 1, "revision": 44, "config": {"providerConfigRules": {"providerRules": [
  {"providerId": "account:zai-individual-coding-plan", "config": {"builtinModelIds": ["GLM-5.3", "GLM-5.3-Flash"]}},
  {"providerId": "account:zai-start-plan", "config": {"builtinModelIds": ["GLM-5.3-Flash", "GLM-5.2", "GLM-5-Turbo"]}}
]}}}`

// writeZCode lays out a ZCode home as 4.0.0 leaves it: the personal file,
// and the built-in catalog it cached for its platform, version and endpoint.
func writeZCode(t *testing.T, content string) string {
	t.Helper()
	v2 := filepath.Join(t.TempDir(), ".zcode", "v2")
	builtin := filepath.Join(v2, "runtime", "provider", "linux-x86_64", "4.0.0", "endpoint-0f3a", "zcode-builtin.json")
	if err := os.MkdirAll(filepath.Dir(builtin), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(builtin, []byte(zcodeBuiltin), 0o600); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(v2, "provider_config.json")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func readZCode(t *testing.T, path string) map[string]any {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var root map[string]any
	if err := json.Unmarshal(raw, &root); err != nil {
		t.Fatalf("provider_config.json no longer parses: %v\n%s", err, raw)
	}
	return root
}

func selectionOf(root map[string]any) map[string]any {
	selection, _ := root["config"].(map[string]any)["defaultModelSelection"].(map[string]any)
	return selection
}

// ZCode has no `--model`: a session's model reaches it as the selection a
// new ZCode starts from. The provider is the person's plan, which only the
// file knows, so it is kept; everything else in the file is ZCode's and
// survives the edit.
func TestSetModelPutsTheModelInZCodesSelectionUnderTheSavedProvider(t *testing.T) {
	path := writeZCode(t, zcodeFile)
	store := agentmodel.New(agentmodel.Options{ZCodeProviders: path})

	if err := store.SetModel(domain.AgentZCode, zcodeSetting("GLM-5.3", "low", "low", "high", "max")); err != nil {
		t.Fatal(err)
	}

	root := readZCode(t, path)
	want := map[string]any{
		"providerId": "account:zai-individual-coding-plan",
		"modelId":    "GLM-5.3",
		"options":    map[string]any{"reasoningLevel": "low"},
	}
	if got := selectionOf(root); !jsonEqual(got, want) {
		t.Fatalf("selection = %v, want %v", got, want)
	}
	config := root["config"].(map[string]any)
	if root["schemaVersion"] != float64(1) || config["providerOrder"] == nil ||
		config["providerConfigRules"] == nil || config["modelConfigRules"] == nil {
		t.Fatalf("lost ZCode's own keys: %v", root)
	}
	if info, _ := os.Stat(path); info.Mode().Perm() != 0o600 {
		t.Fatalf("mode = %v", info.Mode().Perm())
	}
}

// ZCode refuses a selection whose level its model does not offer
// (`reasoning-level-not-supported`), and would then ask for a model in a
// terminal nobody may be watching. With no level chosen, the saved one stays
// when the new model offers it; otherwise the model's last, ZCode's own pick.
func TestSetModelAlwaysWritesALevelTheModelOffers(t *testing.T) {
	cases := []struct {
		name    string
		setting domain.ModelSetting
		want    string
	}{
		{"saved level offered", zcodeSetting("GLM-5.3", "", "low", "high", "max"), "high"},
		{"saved level not offered", zcodeSetting("GLM-5.3-Flash", "", "low", "max"), "max"},
	}
	for _, c := range cases {
		path := writeZCode(t, zcodeFile)
		if err := agentmodel.New(agentmodel.Options{ZCodeProviders: path}).SetModel(domain.AgentZCode, c.setting); err != nil {
			t.Fatal(err)
		}
		level := selectionOf(readZCode(t, path))["options"].(map[string]any)["reasoningLevel"]
		if level != c.want {
			t.Fatalf("%s: level = %v, want %s", c.name, level, c.want)
		}
	}
}

// Which plan serves a model is the person's sign-in. With no selection saved
// (ZCode never set up, or never given a model) the runner has no provider to
// name, so it writes nothing and ZCode asks for a model as it always did.
func TestSetModelLeavesZCodeAloneWithNoProviderSaved(t *testing.T) {
	missing := filepath.Join(t.TempDir(), "provider_config.json")
	if err := agentmodel.New(agentmodel.Options{ZCodeProviders: missing}).SetModel(domain.AgentZCode, zcodeSetting("GLM-5.3", "", "max")); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(missing); !os.IsNotExist(err) {
		t.Fatalf("created a file ZCode never wrote: %v", err)
	}

	unselected := `{"schemaVersion": 1, "config": {"providerConfigRules": {}, "modelConfigRules": {}}}`
	path := writeZCode(t, unselected)
	if err := agentmodel.New(agentmodel.Options{ZCodeProviders: path}).SetModel(domain.AgentZCode, zcodeSetting("GLM-5.3", "", "max")); err != nil {
		t.Fatal(err)
	}
	if raw, _ := os.ReadFile(path); string(raw) != unselected {
		t.Fatalf("rewrote a file with no selection:\n%s", raw)
	}
}

// A schema ZCode has moved past is its own to migrate: written back in the
// old shape, ZCode would refuse its whole provider file.
func TestSetModelRefusesAZCodeFileOfAnotherSchema(t *testing.T) {
	later := `{"schemaVersion": 2, "config": {"defaultModelSelection": {"providerId": "p", "modelId": "m"}}}`
	path := writeZCode(t, later)
	if err := agentmodel.New(agentmodel.Options{ZCodeProviders: path}).SetModel(domain.AgentZCode, zcodeSetting("GLM-5.3", "", "max")); err == nil {
		t.Fatal("edited a schema it does not know")
	}
	if raw, _ := os.ReadFile(path); string(raw) != later {
		t.Fatalf("rewrote it:\n%s", raw)
	}
}

func jsonEqual(a, b any) bool {
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return string(x) == string(y)
}

// The console always sends a model, GLM-5.3 when nobody opened the picker.
// Written under a provider that lacks it (the Start plan, a custom provider),
// it would leave every ZCode on the host asking for a model, a hand-started
// one included, so the file is left as it was; and so it is when ZCode's
// catalog cannot be found to say.
func TestSetModelLeavesZCodeAloneWhenItsProviderDoesNotServeTheModel(t *testing.T) {
	start := strings.Replace(zcodeFile, "account:zai-individual-coding-plan\",\n      \"modelId\"", "account:zai-start-plan\",\n      \"modelId\"", 1)
	custom := strings.Replace(zcodeFile, "account:zai-individual-coding-plan\",\n      \"modelId\"", "example\",\n      \"modelId\"", 1)
	cases := []struct {
		name, file, model string
		levels            []string
	}{
		{"Start plan, GLM-5.3", start, "GLM-5.3", []string{"low", "high", "max"}},
		{"Coding Plan, GLM-5.2", zcodeFile, "GLM-5.2", []string{"high", "max"}},
		{"custom provider", custom, "GLM-5.3", []string{"low", "high", "max"}},
	}
	for _, c := range cases {
		if c.file == zcodeFile && c.name != "Coding Plan, GLM-5.2" {
			t.Fatalf("%s: fixture did not change", c.name)
		}
		path := writeZCode(t, c.file)
		if err := agentmodel.New(agentmodel.Options{ZCodeProviders: path}).SetModel(domain.AgentZCode, zcodeSetting(c.model, "", c.levels...)); err != nil {
			t.Fatal(err)
		}
		if raw, _ := os.ReadFile(path); string(raw) != c.file {
			t.Fatalf("%s: rewrote the selection:\n%s", c.name, raw)
		}
	}

	// The Start plan does serve GLM-5.2, and a custom provider its own model.
	path := writeZCode(t, start)
	if err := agentmodel.New(agentmodel.Options{ZCodeProviders: path}).SetModel(domain.AgentZCode, zcodeSetting("GLM-5.2", "", "high", "max")); err != nil {
		t.Fatal(err)
	}
	if got := selectionOf(readZCode(t, path))["modelId"]; got != "GLM-5.2" {
		t.Fatalf("Start plan GLM-5.2: model = %v", got)
	}
	path = writeZCode(t, custom)
	if err := agentmodel.New(agentmodel.Options{ZCodeProviders: path}).SetModel(domain.AgentZCode, zcodeSetting("example-model", "")); err != nil {
		t.Fatal(err)
	}
	if got := selectionOf(readZCode(t, path)); got["modelId"] != "example-model" || got["options"] != nil {
		t.Fatalf("custom provider: selection = %v", got)
	}

	noCatalog := filepath.Join(t.TempDir(), "provider_config.json")
	if err := os.WriteFile(noCatalog, []byte(zcodeFile), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := agentmodel.New(agentmodel.Options{ZCodeProviders: noCatalog}).SetModel(domain.AgentZCode, zcodeSetting("GLM-5.3", "", "max")); err != nil {
		t.Fatal(err)
	}
	if raw, _ := os.ReadFile(noCatalog); string(raw) != zcodeFile {
		t.Fatalf("wrote with no catalog to check against:\n%s", raw)
	}
}

// A provider file kept in a dotfiles repository is a symlink into it, while
// ZCode keeps its catalog under its own `v2` folder: the catalog is found
// beside the link, so the model is still written, into the link's target.
func TestSetModelFollowsALinkedZCodeFileAndFindsTheCatalogBesideTheLink(t *testing.T) {
	path := writeZCode(t, zcodeFile)
	dotfiles := filepath.Join(t.TempDir(), "provider_config.json")
	if err := os.Rename(path, dotfiles); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(dotfiles, path); err != nil {
		t.Fatal(err)
	}
	if err := agentmodel.New(agentmodel.Options{ZCodeProviders: path}).SetModel(domain.AgentZCode, zcodeSetting("GLM-5.3", "", "low", "high", "max")); err != nil {
		t.Fatal(err)
	}
	if target, err := os.Readlink(path); err != nil || target != dotfiles {
		t.Fatalf("the link was replaced: %q %v", target, err)
	}
	if got := selectionOf(readZCode(t, dotfiles))["modelId"]; got != "GLM-5.3" {
		t.Fatalf("model = %v", got)
	}
}
