package config

import (
	"encoding/json"
	"maps"
	"os"
	"path/filepath"
	"testing"
)

// The cases are what `@oppenheimer/env` answers, held there by its own spec: a
// difference here is one .env read two ways by the API and a Go service.
func TestParseDotenvReadsAFileAsTheNodeLoaderDoes(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "env", "fixtures", "dotenv-cases.json"))
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Name   string
		File   string
		Values map[string]string
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases) == 0 {
		t.Fatal("the shared fixture holds no cases")
	}
	for _, c := range cases {
		t.Run(c.Name, func(t *testing.T) {
			if got := parseDotenv(c.File); !maps.Equal(got, c.Values) {
				t.Errorf("parseDotenv(%q)\n got %q\nwant %q", c.File, got, c.Values)
			}
		})
	}
}

func TestLoadDotenvPrefersTheEnvironmentThenTheLocalFile(t *testing.T) {
	root := t.TempDir()
	for name, body := range map[string]string{
		".env":       "GO_CONFIG_T_REAL=file\nGO_CONFIG_T_LOCAL=base\nGO_CONFIG_T_BASE=base\n",
		".env.local": "GO_CONFIG_T_LOCAL=local\n",
	} {
		if err := os.WriteFile(filepath.Join(root, name), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	for _, key := range []string{"GO_CONFIG_T_LOCAL", "GO_CONFIG_T_BASE"} {
		t.Setenv(key, "") // restores the variable after the test
		if err := os.Unsetenv(key); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("GO_CONFIG_T_REAL", "real")

	if err := LoadDotenv(root); err != nil {
		t.Fatal(err)
	}
	for key, want := range map[string]string{
		"GO_CONFIG_T_REAL":  "real",
		"GO_CONFIG_T_LOCAL": "local",
		"GO_CONFIG_T_BASE":  "base",
	} {
		if got := os.Getenv(key); got != want {
			t.Errorf("%s = %q, want %q", key, got, want)
		}
	}
}
