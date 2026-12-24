package codex

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/pelletier/go-toml/v2"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agenttrust/trust"
)

// Config is Codex's `config.toml`, `~/.codex/config.toml` or
// `$CODEX_HOME/config.toml`; with no path it trusts nothing, and Codex asks.
type Config struct {
	path string
	mu   sync.Mutex
}

var (
	_ trust.Truster            = (*Config)(nil)
	_ trust.InstructionsReader = (*Config)(nil)
)

// NewConfig is the config file at path.
func NewConfig(path string) *Config { return &Config{path: path} }

// Trust implements trust.Truster. It records dir, and the repository a
// worktree belongs to, as `[projects."<dir>"] trust_level = "trusted"`: it
// appends to the person's text, keeps an existing answer, and never writes a
// file that no longer parses.
func (c *Config) Trust(dir string) error {
	if c.path == "" {
		return nil
	}
	c.mu.Lock()
	defer c.mu.Unlock()

	file, err := trust.Read(c.path)
	if err != nil {
		return err
	}
	var config struct {
		Projects map[string]any `toml:"projects"`
	}
	if err := toml.Unmarshal(file.Raw, &config); err != nil {
		return err
	}
	var add strings.Builder
	for _, dir := range trust.Folders(dir) {
		if _, answered := config.Projects[dir]; answered {
			continue
		}
		// A JSON string is a TOML basic string: the same quote, the same
		// escapes.
		key, err := json.Marshal(dir)
		if err != nil {
			return err
		}
		fmt.Fprintf(&add, "\n[projects.%s]\ntrust_level = \"trusted\"\n", key)
	}
	if add.Len() == 0 {
		return nil
	}
	out := append([]byte(nil), file.Raw...)
	if len(out) > 0 && out[len(out)-1] != '\n' {
		out = append(out, '\n')
	}
	out = append(out, add.String()...)
	if err := toml.Unmarshal(out, &config); err != nil {
		return fmt.Errorf("adding the folder would leave %s unreadable: %w", file.Path, err)
	}
	return file.Write(out)
}

// OwnInstructions implements trust.InstructionsReader. It is the
// `developer_instructions` Codex would run with in dir: the project's
// `.codex/config.toml` nearest dir, up to the checkout's root, over the
// person's own config.toml, as Codex ranks them. "" for none, or for files
// that do not parse, which Codex would refuse anyway.
func (c *Config) OwnInstructions(dir string) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, config := range projectConfigs(dir) {
		if value, ok := developerInstructions(config); ok {
			return value
		}
	}
	if c.path == "" {
		return ""
	}
	value, _ := developerInstructions(c.path)
	return value
}

// projectConfigs are the project config files Codex reads for dir, nearest
// first: `.codex/config.toml` in dir and each folder above it, up to the
// one holding `.git`. None when dir is in no checkout.
func projectConfigs(dir string) []string {
	if dir == "" {
		return nil
	}
	var configs []string
	for current := filepath.Clean(dir); ; current = filepath.Dir(current) {
		configs = append(configs, filepath.Join(current, ".codex", "config.toml"))
		if _, err := os.Stat(filepath.Join(current, ".git")); err == nil {
			return configs
		}
		if filepath.Dir(current) == current {
			return nil
		}
	}
}

// developerInstructions reads the key from one config file, and whether the
// file sets it.
func developerInstructions(path string) (string, bool) {
	file, err := trust.Read(path)
	if err != nil || len(file.Raw) == 0 {
		return "", false
	}
	var config struct {
		DeveloperInstructions *string `toml:"developer_instructions"`
	}
	if err := toml.Unmarshal(file.Raw, &config); err != nil || config.DeveloperInstructions == nil {
		return "", false
	}
	return *config.DeveloperInstructions, true
}
