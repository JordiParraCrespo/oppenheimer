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

	runner := filepath.Join(repoRoot, "apps/runner")
	for _, module := range append(sharedModules(t, repoRoot), runner, filepath.Join(repoRoot, "e2e/netsim")) {
		goMod := filepath.Join(module, "go.mod")
		if got := directive(t, goMod, goLine); got != language {
			t.Errorf("%s says go %s; go.work says go %s", goMod, got, language)
		}
		want := ""
		if module == runner {
			want = toolchain
		}
		if got := directive(t, goMod, toolchainLine); got != want {
			t.Errorf("%s has toolchain %q, want %q", goMod, got, want)
		}
	}
}

// sharedModules lists the folder of each module under packages/go.
func sharedModules(t *testing.T, root string) []string {
	t.Helper()
	files, err := filepath.Glob(filepath.Join(root, "packages/go/*/go.mod"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no shared modules found: %v", err)
	}
	folders := make([]string, len(files))
	for i, file := range files {
		folders[i] = filepath.Dir(file)
	}
	return folders
}
