package arch

import (
	"go/ast"
	"go/parser"
	"go/token"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// A rule names functions of a package the runner's code does not use, and
// the files that still do, each with how many times. The counts are exact: a
// new use fails, and so does a list that says more than the code does, so a
// list only ever gets shorter. A file that moves takes its line with it. The
// same thing done through another function passes: a file made with
// `os.OpenFile`, a line written through `slog.Default()`.
type rule struct {
	pkg       string
	functions []string
	// instead is what to write in place of the function.
	instead string
	// home is the package the functions belong in.
	home string
	uses map[string]int
	// statements counts something other than uses of a package.
	statements func(*ast.File) int
}

var rules = map[string]rule{
	"environment reads": {
		pkg:       "os",
		functions: []string{"Getenv", "LookupEnv", "Setenv", "Unsetenv"},
		instead:   "read it in internal/config, or where the command line starts, and pass the value down",
		home:      "config",
		uses: map[string]int{
			"cli/agent_ready_unix.go":             1,
			"cli/agent_files.go":                  4,
			"cli/app.go":                          18,
			"cli/app_devices.go":                  5,
			"cli/bot_jobs.go":                     3,
			"cli/credentials.go":                  1,
			"cli/delegate.go":                     2,
			"cli/look.go":                         5,
			"cli/register.go":                     1,
			"layout/paths.go":                     2,
			"layout/preferences.go":               2,
			"cli/statusline.go":                   2,
			"command/register.go":                 2,
			"command/run.go":                      1,
			"host/adapters/system/machine.go":     1,
			"service/adapters/systemd/manager.go": 1,
			"sessions/adapters/cloud/codex.go":    1,
		},
	},
	"logs through the default logger": {
		pkg:       "log/slog",
		functions: []string{"Debug", "Info", "Warn", "Error", "Log", "LogAttrs", "With", "DebugContext", "InfoContext", "WarnContext", "ErrorContext"},
		instead:   "take a *slog.Logger in Options, so a line carries what its caller bound to it",
		uses: map[string]int{
			"host/app/bot_home_vault.go":      3,
			"sessions/adapters/state/file.go": 1,
		},
	},
	"logs through the package log": {
		pkg:       "log",
		functions: []string{"Print", "Printf", "Println", "Fatal", "Fatalf", "Fatalln", "Panic", "Panicf", "Panicln", "Output", "New", "Default"},
		instead:   "take a *slog.Logger in Options: log writes a line with no level and no keys",
	},
	"jobs that end the runner with a bug": {
		statements: goStatements,
		instead:    "start it with packages/go/core/crash (Go, GoOr, GoIn, Keep): a panic in a bare goroutine ends the process, and every session on the host is served by it",
		uses: map[string]int{
			// Commands a person or an agent runs, each a process of its own.
			"cli/doctor.go": 1,
			"cli/mcp.go":    1,
			// Each answers for its own panic: as a finding, as the error.
			"doctor/doctor.go":       2,
			"sessions/app/places.go": 1,
			// Its panic is meant to end the runner.
			"daemon/hang_watch.go": 2,
			// The process around one agent: it has nothing else to keep alive.
			"sessions/adapters/statuspty/wrapper.go": 3,
			// For tests.
			"sessions/adapters/fake/pty.go": 1,
		},
	},
	"files written by hand": {
		pkg:       "os",
		functions: []string{"WriteFile", "Create", "Rename"},
		instead:   "write it with packages/go/core/atomicfile: a crash halfway leaves the old file, not half of the new one",
		uses: map[string]int{
			"cli/app_devices.go":                         1,
			"daemon/link_routes.go":                      1,
			"cli/pty.go":                                 1,
			"host/adapters/chrome/instance.go":           1,
			"host/adapters/system/bot_home_git.go":       1,
			"host/app/bot_home.go":                       1,
			"host/app/bot_home_vault.go":                 3,
			"host/app/bot_jobs.go":                       5,
			"service/adapters/launchd/manager.go":        1,
			"service/adapters/systemd/manager.go":        1,
			"sessions/adapters/files/files.go":           1,
			"sessions/adapters/git/stores.go":            1,
			"sessions/adapters/tmux/tmux.go":             1,
			"sessions/adapters/workfolder/workfolder.go": 1,
			"updates/adapters/binaries/bundle.go":        3,
		},
	},
}

func TestExceptionsOnlyGetFewer(t *testing.T) {
	root, err := filepath.Abs("..")
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]map[string]int{}
	for name := range rules {
		found[name] = map[string]int{}
	}
	err = filepath.WalkDir(root, func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		f, err := parser.ParseFile(token.NewFileSet(), path, nil, parser.SkipObjectResolution)
		if err != nil {
			return err
		}
		// A package that imports testing is a helper of tests, held as one.
		if imports(f, "testing") {
			return nil
		}
		for name, r := range rules {
			if r.home != "" && strings.HasPrefix(rel, r.home+"/") {
				continue
			}
			count := r.statements
			if count == nil {
				count = func(f *ast.File) int { return usesOf(f, r.pkg, r.functions) }
			}
			if n := count(f); n > 0 {
				found[name][rel] = n
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for name, r := range rules {
		files := map[string]bool{}
		for file := range r.uses {
			files[file] = true
		}
		for file := range found[name] {
			files[file] = true
		}
		for _, file := range slices.Sorted(maps.Keys(files)) {
			switch has, listed := found[name][file], r.uses[file]; {
			case has > listed:
				t.Errorf("%s: %s has %d, its list allows %d: %s", name, file, has, listed, r.instead)
			case has < listed:
				t.Errorf("%s: %s has %d now, its list says %d: lower it, or remove the line at 0", name, file, has, listed)
			}
		}
	}
}

func imports(f *ast.File, pkg string) bool {
	return slices.ContainsFunc(f.Imports, func(imp *ast.ImportSpec) bool { return imp.Path.Value == strconv.Quote(pkg) })
}

// goStatements counts what starts a goroutine: the statement and a wait or
// error group's Go.
func goStatements(f *ast.File) int {
	n := 0
	ast.Inspect(f, func(node ast.Node) bool {
		switch node := node.(type) {
		case *ast.GoStmt:
			n++
		case *ast.CallExpr:
			// A group's own Go, which takes the function and nothing else.
			if sel, ok := node.Fun.(*ast.SelectorExpr); ok && sel.Sel.Name == "Go" && len(node.Args) == 1 {
				n++
			}
		}
		return true
	})
	return n
}

// usesOf counts the mentions of functions of package pkg in f, called or
// passed as a value.
func usesOf(f *ast.File, pkg string, functions []string) int {
	n := 0
	for _, name := range namesFrom(f, pkg) {
		if slices.Contains(functions, name) {
			n++
		}
	}
	return n
}

// namesFrom lists what f mentions of package pkg, as often as it does and
// under whatever name it imports the package.
func namesFrom(f *ast.File, pkg string) []string {
	name := ""
	for _, imp := range f.Imports {
		if path, err := strconv.Unquote(imp.Path.Value); err == nil && path == pkg {
			name = pkg[strings.LastIndex(pkg, "/")+1:]
			if imp.Name != nil {
				name = imp.Name.Name
			}
		}
	}
	var names []string
	ast.Inspect(f, func(node ast.Node) bool {
		if sel, ok := node.(*ast.SelectorExpr); ok {
			if from, ok := sel.X.(*ast.Ident); ok && name != "" && from.Name == name {
				names = append(names, sel.Sel.Name)
			}
		}
		return true
	})
	return names
}

// The count is what the lists rest on: it sees a function passed as a value
// and a package imported under another name, and not a method that shares a
// function's name. The last cases name each function of a rule, because no
// count of the runner's files misses one that none of them uses.
func TestUsesOfAPackageAreCounted(t *testing.T) {
	for name, c := range map[string]struct {
		rule, source string
		want         int
	}{
		"called and passed":     {"environment reads", "package p\nimport \"os\"\nvar a = os.Getenv(\"A\")\nvar b = os.Getenv", 2},
		"under another name":    {"environment reads", "package p\nimport system \"os\"\nvar a = system.Getenv(\"A\")", 1},
		"a method of that name": {"environment reads", "package p\nimport \"os\"\nvar _ = os.Args\nfunc f(e env) { e.Getenv(\"A\") }", 0},
		"no import of os":       {"environment reads", "package p\nfunc f(os env) { os.Getenv(\"A\") }", 0},

		"the environment": {"environment reads", `package p; import "os"
			var all = []any{os.Getenv, os.LookupEnv, os.Setenv, os.Unsetenv}`, 4},
		"the default logger": {"logs through the default logger", `package p; import "log/slog"
			var all = []any{slog.Debug, slog.Info, slog.Warn, slog.Error, slog.Log, slog.LogAttrs, slog.With,
				slog.DebugContext, slog.InfoContext, slog.WarnContext, slog.ErrorContext}`, 11},
		"the package log": {"logs through the package log", `package p; import "log"
			var all = []any{log.Print, log.Printf, log.Println, log.Fatal, log.Fatalf, log.Fatalln,
				log.Panic, log.Panicf, log.Panicln, log.Output, log.New, log.Default}`, 12},
		"a file": {"files written by hand", `package p; import "os"
			var all = []any{os.WriteFile, os.Create, os.Rename}`, 3},
	} {
		t.Run(name, func(t *testing.T) {
			f, err := parser.ParseFile(token.NewFileSet(), "p.go", c.source, parser.SkipObjectResolution)
			if err != nil {
				t.Fatal(err)
			}
			if got := usesOf(f, rules[c.rule].pkg, rules[c.rule].functions); got != c.want {
				t.Fatalf("counted %d uses, want %d", got, c.want)
			}
		})
	}
}
