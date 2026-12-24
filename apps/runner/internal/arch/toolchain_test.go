package arch

import (
	"os"
	"path/filepath"
	"regexp"
	"testing"
)

const repoRoot = "../../../.."

var (
	goLine        = regexp.MustCompile(`(?m)^go (\S+)$`)
	toolchainLine = regexp.MustCompile(`(?m)^toolchain (\S+)$`)
)

func directive(t *testing.T, path string, line *regexp.Regexp) string {
	t.Helper()
	source, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if match := line.FindStringSubmatch(string(source)); match != nil {
		return match[1]
	}
	return ""
}

// Inside the workspace the go command reads go.work's toolchain and ignores
// every go.mod's, so a version raised in go.mod alone builds releases with the
// old compiler and nothing says so. The runner's go.mod repeats the line
// because its Docker image builds without the workspace.
func TestTheWorkspaceNamesOneGoVersion(t *testing.T) {
	workspace := filepath.Join(repoRoot, "go.work")
	language, toolchain := directive(t, workspace, goLine), directive(t, workspace, toolchainLine)
	if toolchain == "" {
		t.Error("go.work has no toolchain line: releases would be built with whatever Go is installed")
	}

	modules, err := filepath.Glob(filepath.Join(repoRoot, "packages/go/*/go.mod"))
	if err != nil || len(modules) == 0 {
		t.Fatalf("no shared modules found: %v", err)
	}
	runner := filepath.Join(repoRoot, "apps/runner/go.mod")
	modules = append(modules, runner, filepath.Join(repoRoot, "e2e/netsim/go.mod"))
	for _, module := range modules {
		if got := directive(t, module, goLine); got != language {
			t.Errorf("%s says go %s; go.work says go %s", module, got, language)
		}
		want := ""
		if module == runner {
			want = toolchain
		}
		if got := directive(t, module, toolchainLine); got != want {
			t.Errorf("%s has toolchain %q, want %q", module, got, want)
		}
	}
}
