// Package config is the environment-loading toolkit every Go service
// shares: the root .env loader that mirrors @oppenheimer/env, and typed accessors
// that collect every parse error so a misconfigured process reports all of
// them at once.
package config

import (
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode"
)

// workspaceMarker identifies the monorepo root: the file that declares the
// pnpm workspace is what `@oppenheimer/env` looks for first.
const workspaceMarker = "pnpm-workspace.yaml"

// FindWorkspaceRoot walks up from dir until it finds the marker.
func FindWorkspaceRoot(dir string) (string, bool) {
	for {
		if _, err := os.Stat(filepath.Join(dir, workspaceMarker)); err == nil {
			return dir, true
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "", false
		}
		dir = parent
	}
}

// LoadDotenv applies the root `.env` then `.env.local` (local wins between
// the files) without overwriting anything already in the environment — real
// variables always win, which is what makes the same binary correct in CI
// and in a container. A missing file is not an error.
func LoadDotenv(root string) error {
	for _, name := range []string{".env.local", ".env"} {
		if err := applyFile(filepath.Join(root, name)); err != nil {
			return err
		}
	}
	return nil
}

func applyFile(path string) error {
	src, err := os.ReadFile(path) //nolint:gosec // path is <workspace root>/.env, derived from a marker file, not from input
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for key, value := range parseDotenv(string(src)) {
		if _, exists := os.LookupEnv(key); exists {
			continue
		}
		if err := os.Setenv(key, value); err != nil {
			return err
		}
	}
	return nil
}

// assignment is the LINE pattern of the `dotenv` package `@oppenheimer/env`
// parses with, `\s` spelled out as JavaScript's. A quoted value may span lines
// and be followed by a comment; a bare one ends at the first `#`.
var assignment = regexp.MustCompile(strings.ReplaceAll(
	`(?m)^\s*(?:export\s+)?([\w.-]+)(?:\s*=\s*?|:\s+?)`+
		`(\s*'(?:\\'|[^'])*'|\s*"(?:\\"|[^"])*"|\s*`+"`(?:\\\\`|[^`])*`"+`|[^#\r\n]+)?`+
		`\s*(?:#.*)?$`,
	`\s`, `[\s\v\p{Z}\x{FEFF}]`))

// parseDotenv reads a file as `@oppenheimer/env` does, so one .env means the same
// to the API and to a Go service; the last assignment of a key wins. Both are
// held to packages/env/fixtures/dotenv-cases.json.
func parseDotenv(src string) map[string]string {
	src = strings.ReplaceAll(strings.ReplaceAll(src, "\r\n", "\n"), "\r", "\n")
	values := map[string]string{}
	for _, m := range assignment.FindAllStringSubmatch(src, -1) {
		values[m[1]] = unquote(strings.TrimFunc(m[2], isSpace))
	}
	return values
}

// unquote drops one pair of matching quotes. Only a value that opens with a
// double quote has its `\n` and `\r` expanded.
func unquote(v string) string {
	if v == "" {
		return v
	}
	quote := v[0]
	if len(v) >= 2 && strings.IndexByte("'\"`", quote) >= 0 && v[len(v)-1] == quote {
		v = v[1 : len(v)-1]
	}
	if quote == '"' {
		v = strings.ReplaceAll(strings.ReplaceAll(v, `\n`, "\n"), `\r`, "\r")
	}
	return v
}

// isSpace is what JavaScript trims: a byte order mark is a space there, a NEL is not.
func isSpace(r rune) bool {
	return r == '\uFEFF' || (r != '\u0085' && unicode.IsSpace(r))
}
