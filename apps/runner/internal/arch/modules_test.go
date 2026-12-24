package arch

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// unconverted are the contexts the composition root still wires by hand,
// from their adapters. A context that gains its module.go leaves this list,
// and a new one never joins it.
var unconverted = []string{"host", "pairing", "service", "sessions", "updates"}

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
		if slices.Contains(unconverted, name) {
			if err == nil {
				t.Errorf("%s has a module.go now: take it off the unconverted list", name)
			}
			continue
		}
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

// The composition roots reach a converted context through its module only.
func TestNothingOutsideAModuleNamesItsAdapters(t *testing.T) {
	err := filepath.WalkDir("..", func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		rel, _ := filepath.Rel("..", path)
		file, err := parser.ParseFile(token.NewFileSet(), path, nil, parser.ImportsOnly)
		if err != nil {
			return err
		}
		for _, imp := range file.Imports {
			target, internal := strings.CutPrefix(strings.Trim(imp.Path.Value, `"`), modulePrefix)
			ctx, layer := split(target)
			if !internal || ctx == "" || slices.Contains(unconverted, ctx) || sameContext(filepath.ToSlash(filepath.Dir(rel)), target) {
				continue
			}
			if strings.HasPrefix(layer, "adapters/") && !slices.Contains(rootAdapters, target) {
				t.Errorf("%s imports %s: go through the %s module", rel, target, ctx)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

// rootAdapters are the adapters a composition root picks itself, because
// which one it is depends on the service's configuration.
var rootAdapters = []string{"apikeys/adapters/postgres"}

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
