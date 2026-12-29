package arch

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// Every context has one front door, the same shape in each: `Deps` is what
// it is built from, `New(Deps)` builds it, and `Module` holds what it offers.
// A context with a link adapter hands out its route from the module, so
// nothing outside the context names one of its adapters.
//
// The regression is a context wired from outside: its adapters imported by
// the composition root, or a constructor of its own shape that the next one
// copies.
func TestEveryContextHasOneFrontDoor(t *testing.T) {
	for _, name := range contexts {
		dir := filepath.Join("..", name)
		file, err := parser.ParseFile(token.NewFileSet(), filepath.Join(dir, "module.go"), nil, 0)
		if err != nil {
			t.Errorf("%s has no module.go that reads: %v", name, err)
			continue
		}
		for _, problem := range moduleProblems(file, isDir(filepath.Join(dir, "adapters", "linkhandler"))) {
			t.Errorf("%s/module.go %s", name, problem)
		}
	}
}

// A folder with a domain is a context, and one missing from the list would
// be held to none of these rules.
func TestEveryContextIsListed(t *testing.T) {
	entries, err := os.ReadDir("..")
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		if isDir(filepath.Join("..", entry.Name(), "domain")) && !isContext(entry.Name()) {
			t.Errorf("%s has a domain and is not in contexts (arch_test.go)", entry.Name())
		}
	}
}

// The composition root and the binary reach a context through its module only.
func TestNothingOutsideAModuleNamesItsAdapters(t *testing.T) {
	for _, breach := range adaptersNamedOutside(t, "../..") {
		t.Error(breach)
	}
}

func TestAnAdapterNamedOutsideItsModuleIsSeen(t *testing.T) {
	const imports = `; import _ "` + modulePrefix + `sessions/adapters/tmux"`
	root := t.TempDir()
	writeFiles(t, root, map[string]string{
		"cmd/runner/main.go":          "package main" + imports,
		"cmd/runner/main_test.go":     "package main" + imports,
		"internal/cli/app.go":         "package cli" + imports,
		"internal/daemon/run.go":      `package daemon; import _ "` + modulePrefix + `sessions"`,
		"internal/sessions/module.go": "package sessions" + imports,
	})
	want := []string{"cmd/runner/main.go imports", "internal/cli/app.go imports"}
	if got := adaptersNamedOutside(t, root); !slices.EqualFunc(got, want, strings.HasPrefix) {
		t.Fatalf("saw %q, want %q", got, want)
	}
}

// adaptersNamedOutside says which files of the app at root import an adapter of
// a context that is not theirs. A test may.
func adaptersNamedOutside(t *testing.T, root string) []string {
	t.Helper()
	var breaches []string
	for _, file := range slices.Concat(goFilesUnder(t, filepath.Join(root, "cmd")), goFilesUnder(t, filepath.Join(root, "internal"))) {
		if strings.HasSuffix(file, "_test.go") {
			continue
		}
		parsed, err := parser.ParseFile(token.NewFileSet(), file, nil, parser.ImportsOnly)
		if err != nil {
			t.Fatal(err)
		}
		rel, _ := filepath.Rel(root, file)
		rel = filepath.ToSlash(rel)
		from := strings.TrimPrefix(path.Dir(rel), "internal/")
		for _, imp := range parsed.Imports {
			target := strings.TrimPrefix(strings.Trim(imp.Path.Value, `"`), modulePrefix)
			ctx, layer := split(target)
			if strings.HasPrefix(layer, "adapters/") && !sameContext(from, target) {
				breaches = append(breaches, rel+" imports "+target+": go through the "+ctx+" module")
			}
		}
	}
	return breaches
}

// moduleProblems is what keeps a module.go from the contract.
func moduleProblems(file *ast.File, onLink bool) []string {
	var problems []string
	structs := map[string]bool{}
	var built, routed bool
	for _, decl := range file.Decls {
		switch d := decl.(type) {
		case *ast.GenDecl:
			for _, spec := range d.Specs {
				if s, ok := spec.(*ast.TypeSpec); ok {
					_, structs[s.Name.Name] = s.Type.(*ast.StructType)
				}
			}
		case *ast.FuncDecl:
			switch {
			case d.Recv == nil && d.Name.Name == "New":
				built = len(d.Type.Params.List) == 1 && typeName(d.Type.Params.List[0].Type) == "Deps" &&
					d.Type.Results != nil && typeName(d.Type.Results.List[0].Type) == "Module"
			case d.Recv != nil && typeName(d.Recv.List[0].Type) == "Module" && d.Name.Name == "Route":
				routed = d.Type.Results != nil && typeName(d.Type.Results.List[0].Type) == "link.Route"
			}
		}
	}
	for _, name := range []string{"Deps", "Module"} {
		if !structs[name] {
			problems = append(problems, "declares no struct "+name)
		}
	}
	if !built {
		problems = append(problems, "has no New(Deps) that returns its Module")
	}
	if onLink && !routed {
		problems = append(problems, "has a link adapter and no Module.Route that returns its link.Route")
	}
	return problems
}

// typeName is a type as written, without its pointer: Module, link.Route.
func typeName(expr ast.Expr) string {
	switch e := expr.(type) {
	case *ast.StarExpr:
		return typeName(e.X)
	case *ast.Ident:
		return e.Name
	case *ast.SelectorExpr:
		return typeName(e.X) + "." + e.Sel.Name
	}
	return ""
}

func isDir(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

// The check itself says no: a contract that accepts anything holds nothing.
func TestTheModuleContractRefusesAnotherShape(t *testing.T) {
	for name, source := range map[string]string{
		"a constructor of its own": "package x\ntype Deps struct{}\ntype Module struct{}\nfunc New(dir string) Module { return Module{} }\nfunc (m Module) Route() link.Route { return nil }",
		"a service, not a module":  "package x\ntype Deps struct{}\ntype Module struct{}\nfunc New(d Deps) *app.Service { return nil }\nfunc (m Module) Route() link.Route { return nil }",
		"no route":                 "package x\ntype Deps struct{}\ntype Module struct{}\nfunc New(d Deps) Module { return Module{} }",
		"no deps":                  "package x\ntype Module struct{}\nfunc New(d Deps) (*Module, error) { return nil, nil }\nfunc (m Module) Route() link.Route { return nil }",
	} {
		file, err := parser.ParseFile(token.NewFileSet(), "module.go", source, 0)
		if err != nil {
			t.Fatal(err)
		}
		if len(moduleProblems(file, true)) != 1 {
			t.Errorf("%s: %v, want one problem", name, moduleProblems(file, true))
		}
	}
}
