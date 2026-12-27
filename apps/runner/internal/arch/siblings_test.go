package arch

import (
	"encoding/json"
	"go/parser"
	"go/token"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
)

const sharedFolder = "packages/go/"

// In the workspace the go command finds a sibling through go.work and never
// says that go.mod leaves it out. The runner's Docker image builds without the
// workspace, and is the first to fail. Turborepo goes by package.json: without
// the line there, a change in the sibling runs no test of who uses it.
func TestEachModuleNamesTheSiblingsItUses(t *testing.T) {
	for _, missing := range leftOut(t, repoRoot) {
		t.Error(missing)
	}
}

func TestEachModuleIsLookedAt(t *testing.T) {
	root := t.TempDir()
	writeFiles(t, root, map[string]string{
		"go.work":                           "use ./apps/runner\n",
		"apps/runner/go.mod":                "",
		"apps/runner/package.json":          "{}",
		"apps/runner/main.go":               "package main\n\nimport _ \"" + sharedPrefix + "health\"\n",
		"packages/go/health/go.mod":         "",
		"packages/go/health/package.json":   "{}",
		"packages/go/health/health_test.go": "package health\n\nimport _ \"" + sharedPrefix + "core\"\n",
	})
	missing := leftOut(t, root)
	for _, want := range []string{
		"apps/runner/go.mod does not require",
		"packages/go/health is not in go.work",
		"packages/go/health/go.mod does not require",
	} {
		if !slices.ContainsFunc(missing, func(got string) bool { return strings.HasPrefix(got, want) }) {
			t.Errorf("saw %q, and not that %s", missing, want)
		}
	}
}

// leftOut says what go.work, and each Go module under root, leave out.
func leftOut(t *testing.T, root string) []string {
	t.Helper()
	workspace := readFile(t, filepath.Join(root, "go.work"))
	missing := unnamedSiblings(t, root, "apps/runner")
	for _, folder := range sharedModules(t, root) {
		module := sharedFolder + filepath.Base(folder)
		if !hasLine(workspace, regexp.QuoteMeta("./"+module)) {
			missing = append(missing, module+" is not in go.work, so golangci-lint passes it by: add it to `use`")
		}
		missing = append(missing, unnamedSiblings(t, root, module)...)
	}
	return missing
}

func TestASiblingThatIsNotNamedIsSeen(t *testing.T) {
	const (
		core     = sharedPrefix + "core"
		httpx    = sharedPrefix + "httpx"
		goMod    = "require " + httpx + " v0.0.0\nrequire " + core + " v0.0.0 // indirect\n\nreplace (\n\t" + core + " => ../../packages/go/core\n\t" + httpx + " => ../../packages/go/httpx\n)\n"
		manifest = `{"devDependencies": {"@oppenheimer/go-httpx": "workspace:*"}}`
	)
	root := t.TempDir()
	writeFiles(t, root, map[string]string{
		"packages/go/core/problem/problem.go": "package problem\n",
		"packages/go/health/health.go":        "package health\n",
		"packages/go/httpx/router.go":         "package httpx\n\nimport _ \"" + core + "/problem\"\n",
		"packages/go/httpx/router_test.go":    "package httpx\n\nimport _ \"" + sharedPrefix + "health\"\n",
		"apps/runner/main_test.go":            "package main\n\nimport _ \"" + httpx + "\"\n",
	})

	for name, c := range map[string]struct {
		goMod, manifest string
		missing         []string
	}{
		"each one named": {goMod, manifest, nil},
		"no replace": {
			strings.Replace(goMod, httpx+" =>", "example.com/httpx =>", 1), manifest,
			[]string{"go.mod does not say where " + httpx},
		},
		"no replace of what the sibling imports": {
			strings.Replace(goMod, core+" =>", "example.com/core =>", 1), manifest,
			[]string{"go.mod does not say where " + core},
		},
		"a replace that leads elsewhere": {
			strings.Replace(goMod, "=> ../../packages/go/core", "=> ../core", 1), manifest,
			[]string{"go.mod does not say where " + core},
		},
		"no require": {
			strings.Replace(goMod, "require "+httpx, "require example.com/httpx", 1), manifest,
			[]string{"go.mod does not require " + httpx},
		},
		"not in package.json": {goMod, `{}`, []string{"package.json does not declare @oppenheimer/go-httpx"}},
		"from a registry": {
			goMod, strings.Replace(manifest, "workspace:*", "^0.1.0", 1),
			[]string{"package.json does not declare @oppenheimer/go-httpx"},
		},
	} {
		t.Run(name, func(t *testing.T) {
			writeFiles(t, root, map[string]string{
				"apps/runner/go.mod":       c.goMod,
				"apps/runner/package.json": c.manifest,
			})
			missing := unnamedSiblings(t, root, "apps/runner")
			if !slices.EqualFunc(missing, c.missing, func(got, want string) bool {
				return strings.HasPrefix(got, "apps/runner/"+want)
			}) {
				t.Fatalf("saw %q, want %q", missing, c.missing)
			}
		})
	}
}

// unnamedSiblings says what the go.mod and the package.json of a module leave
// out of the shared modules it uses, as `go mod tidy` counts them: what its
// files import, its tests among them, and what that imports in turn.
func unnamedSiblings(t *testing.T, root, module string) []string {
	t.Helper()
	dir := filepath.Join(root, module)
	goMod := readFile(t, filepath.Join(dir, "go.mod"))
	var manifest struct {
		DevDependencies map[string]string `json:"devDependencies"`
	}
	if err := json.Unmarshal([]byte(readFile(t, filepath.Join(dir, "package.json"))), &manifest); err != nil {
		t.Fatal(err)
	}

	imported := importsOfShared(t, goFilesUnder(t, dir))
	siblings := func(packages []string) []string {
		return slices.DeleteFunc(modulesOf(packages), func(name string) bool { return sharedFolder+name == module })
	}
	var missing []string
	for _, sibling := range siblings(withWhatTheyImport(t, root, imported)) {
		path := sharedPrefix + sibling
		to, err := filepath.Rel(dir, filepath.Join(root, sharedFolder, sibling))
		if err != nil {
			t.Fatal(err)
		}
		if !hasLine(goMod, `(require )?`+regexp.QuoteMeta(path)+` v\S+`) {
			missing = append(missing, module+"/go.mod does not require "+path+": add it at v0.0.0")
		}
		if replace := path + " => " + filepath.ToSlash(to); !hasLine(goMod, `(replace )?`+regexp.QuoteMeta(replace)) {
			missing = append(missing, module+"/go.mod does not say where "+path+" is, and no proxy has it: add `replace "+replace+"`")
		}
	}
	for _, sibling := range siblings(imported) {
		if name := "@oppenheimer/go-" + sibling; manifest.DevDependencies[name] != "workspace:*" {
			missing = append(missing, module+"/package.json does not declare "+name+": add it to devDependencies as `workspace:*` and run `pnpm install`")
		}
	}
	return missing
}

// hasLine reports whether a line of text is what pattern says, but for its
// indent and a comment behind it.
func hasLine(text, pattern string) bool {
	return regexp.MustCompile(`(?m)^[ \t]*` + pattern + `([ \t]*//.*)?$`).MatchString(text)
}

// withWhatTheyImport adds to packages of packages/go every other one that they
// are built from.
func withWhatTheyImport(t *testing.T, root string, packages []string) []string {
	t.Helper()
	all := slices.Clone(packages)
	for i := 0; i < len(all); i++ {
		files, err := filepath.Glob(filepath.Join(root, sharedFolder, all[i], "*.go"))
		if err != nil {
			t.Fatal(err)
		}
		files = slices.DeleteFunc(files, func(file string) bool { return strings.HasSuffix(file, "_test.go") })
		for _, next := range importsOfShared(t, files) {
			if !slices.Contains(all, next) {
				all = append(all, next)
			}
		}
	}
	return all
}

// importsOfShared lists the packages of packages/go that files import.
func importsOfShared(t *testing.T, files []string) []string {
	t.Helper()
	found := map[string]bool{}
	for _, file := range files {
		f, err := parser.ParseFile(token.NewFileSet(), file, nil, parser.ImportsOnly)
		if err != nil {
			t.Fatal(err)
		}
		for _, imp := range f.Imports {
			path, err := strconv.Unquote(imp.Path.Value)
			if pkg, isShared := strings.CutPrefix(path, sharedPrefix); err == nil && isShared {
				found[pkg] = true
			}
		}
	}
	return slices.Sorted(maps.Keys(found))
}

// modulesOf turns packages of packages/go, `core/problem`, into their modules.
func modulesOf(packages []string) []string {
	names := map[string]bool{}
	for _, pkg := range packages {
		name, _, _ := strings.Cut(pkg, "/")
		names[name] = true
	}
	return slices.Sorted(maps.Keys(names))
}

func goFilesUnder(t *testing.T, dir string) []string {
	t.Helper()
	var files []string
	err := filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && strings.HasSuffix(path, ".go") {
			files = append(files, path)
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return files
}

func readFile(t *testing.T, path string) string {
	t.Helper()
	text, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(text)
}

// writeFiles writes each text at its path under root.
func writeFiles(t *testing.T, root string, texts map[string]string) {
	t.Helper()
	for path, text := range texts {
		file := filepath.Join(root, path)
		if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}
