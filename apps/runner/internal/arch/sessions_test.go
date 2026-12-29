package arch

import (
	"go/ast"
	"go/parser"
	"go/token"
	"maps"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// One process changes the host's sessions, and what a command saves is an edit
// to the record as it stands then. A new command that does neither builds,
// lints and passes every other test, so these look for it.

// holders are the functions of `cli` that run what they are handed last while
// this process holds the host's sessions.
var holders = []string{"changeSessions", "changeHere"}

// readsOfSessions are what a subcommand may ask without holding the sessions.
// What is not here counts as a change, and so does RefreshAll: it saves what
// it sees.
var readsOfSessions = []string{"ForAccount", "Get", "List", "Reload", "Running"}

// sessionServices are the types those are methods of, as `cli` writes them.
var sessionServices = []string{"sessionsapp.Service", "sessionsapp.AccountSessions"}

func TestASubcommandHoldsTheSessionsItChanges(t *testing.T) {
	for _, change := range changesNotHeld(t, "..") {
		t.Error(change)
	}
}

func TestAChangeThatIsNotHeldIsSeen(t *testing.T) {
	root := t.TempDir()
	writeFiles(t, root, map[string]string{
		"cli/accounts.go": `package cli
			func (a *App) Forget(account string) {
				view := a.Sessions.ForAccount(account, nil)
				if len(view.List()) > 0 { view.EndAll(ctx) }
			}`,
		"cli/close.go": `package cli
			func (a *App) CloseSession(id string) error {
				return a.changeSessions(ctx, func(d Delegation) error { return a.Sessions.Reload() },
					func() error { a.Sessions.Keep(id, false); return a.closeHere(id) })
			}
			func (a *App) closeHere(id string) error { a.endWindow(id); return a.Sessions.Close(ctx, id) }
			func (a *App) endWindow(id string) { a.Sessions.CloseWindow(ctx, id) }`,
		"cli/list.go": `package cli
			func (a *App) listed() { a.changeHere(func() error { a.Sessions.RefreshAll(ctx); return nil }) }
			func (a *App) ListSessions() { a.Sessions.RefreshAll(ctx) }`,
		"cli/mcp.go": `package cli; var tools = []tool{{run: func(a *App) { a.Sessions.Stop(ctx, id) }}}`,
		"cli/pause.go": `package cli
			func (a *App) PauseSession(id string) { var sessions = a.Sessions; sessions.Pause(ctx, id) }`,
		"cli/restart.go": `package cli
			func wipe(view *sessionsapp.AccountSessions) { view.WipeAll(ctx) }
			func restart(sessions *sessionsapp.Service) {
				sessions.Restart(ctx, id)
				wipe(sessions.ForAccount(account, nil))
			}
			func (a *App) RestartSessions(account string) { restart(a.Sessions) }`,
		"cli/stop.go": `package cli
			func (a *App) StopSession(id string) error {
				return a.changeSessions(ctx, func(d Delegation) error { return a.Sessions.Stop(ctx, id) }, here)
			}`,
		"cli/stop_test.go": `package cli; func TestStop() { a.Sessions.Stop(ctx, id) }`,
		"command/stop.go":  `package command; func Stop(app *cli.App) { app.Sessions.ForAccount(account, nil).Stop(ctx, id) }`,
	})
	want := []string{
		"cli/accounts.go calls EndAll",
		"cli/list.go calls RefreshAll",
		"cli/mcp.go calls Stop",
		"cli/pause.go calls Pause",
		"cli/restart.go calls WipeAll",
		"cli/restart.go calls Restart",
		"cli/stop.go calls Stop",
		"command/stop.go calls Stop",
	}
	if got := changesNotHeld(t, root); !slices.EqualFunc(got, want, strings.HasPrefix) {
		t.Fatalf("saw %q, want %q", got, want)
	}
}

// changesNotHeld says what the subcommands under root, which is `internal/`,
// change of the host's sessions without holding them.
func changesNotHeld(t *testing.T, root string) []string {
	t.Helper()
	files := map[string]*ast.File{}
	for _, pkg := range []string{"cli", "command"} {
		for _, path := range goFilesUnder(t, filepath.Join(root, pkg)) {
			if strings.HasSuffix(path, "_test.go") {
				continue
			}
			file, err := parser.ParseFile(token.NewFileSet(), path, nil, parser.SkipObjectResolution)
			if err != nil {
				t.Fatal(err)
			}
			rel, _ := filepath.Rel(root, path)
			files[filepath.ToSlash(rel)] = file
		}
	}
	// Half of a change may be a function of its own, and call another. One is
	// held as long as only a holder and held ones name it. Each round may find
	// one that is not, and then what it names is not held either.
	named := map[string]bool{}
	isHeld := func(decl ast.Decl) bool {
		f, ok := decl.(*ast.FuncDecl)
		return ok && !f.Name.IsExported() && !named[f.Name.Name]
	}
	for before := -1; before < len(named); {
		before = len(named)
		for _, file := range files {
			for _, decl := range file.Decls {
				if isHeld(decl) {
					continue
				}
				walkNotHeld(decl, func(node ast.Node) {
					if name, ok := node.(*ast.Ident); ok {
						named[name.Name] = true
					}
				})
			}
		}
	}
	var changes []string
	for _, rel := range slices.Sorted(maps.Keys(files)) {
		for _, decl := range files[rel].Decls {
			if isHeld(decl) {
				continue
			}
			for _, method := range changesIn(decl) {
				changes = append(changes, rel+" calls "+method+" of the sessions and does not hold them, so two processes can write at once: make the change in the last function that changeSessions is handed, as CloseSession does, or list a method that only reads in readsOfSessions")
			}
		}
	}
	return changes
}

// changesIn lists the methods that change a session and that decl names on the
// service, whether it is App's, a variable's or a parameter's.
func changesIn(decl ast.Decl) []string {
	services := map[string]bool{}
	if f, ok := decl.(*ast.FuncDecl); ok {
		for _, param := range f.Type.Params.List {
			for _, name := range param.Names {
				services[name.Name] = slices.Contains(sessionServices, typeName(param.Type))
			}
		}
	}
	var isService func(ast.Expr) bool
	isService = func(expr ast.Expr) bool {
		switch e := expr.(type) {
		case *ast.Ident:
			return services[e.Name]
		case *ast.SelectorExpr:
			return e.Sel.Name == "Sessions" || (e.Sel.Name == "ForAccount" && isService(e.X))
		case *ast.CallExpr:
			return isService(e.Fun)
		}
		return false
	}
	var changes []string
	walkNotHeld(decl, func(node ast.Node) {
		switch n := node.(type) {
		case *ast.AssignStmt:
			for i, value := range n.Rhs {
				if name, ok := n.Lhs[i].(*ast.Ident); ok {
					services[name.Name] = isService(value)
				}
			}
		case *ast.ValueSpec:
			for i, value := range n.Values {
				services[n.Names[i].Name] = isService(value)
			}
		case *ast.SelectorExpr:
			if isService(n.X) && !slices.Contains(readsOfSessions, n.Sel.Name) {
				changes = append(changes, n.Sel.Name)
			}
		}
	})
	return changes
}

// walkNotHeld visits what node is made of, but for what a holder runs.
func walkNotHeld(node ast.Node, visit func(ast.Node)) {
	ast.Inspect(node, func(n ast.Node) bool {
		if call, ok := n.(*ast.CallExpr); ok {
			if called, ok := call.Fun.(*ast.SelectorExpr); ok && slices.Contains(holders, called.Sel.Name) {
				for _, arg := range call.Args[:len(call.Args)-1] {
					walkNotHeld(arg, visit)
				}
				return false
			}
		}
		visit(n)
		return true
	})
}

func TestOnlyACreateSavesAWholeSession(t *testing.T) {
	for _, save := range wholeSessionsSaved(t, "..") {
		t.Error(save)
	}
}

func TestAWholeSessionThatIsSavedIsSeen(t *testing.T) {
	root := t.TempDir()
	writeFiles(t, root, map[string]string{
		"sessions/app/create.go":      `package app; func (s *Service) end() { s.record(session) }`,
		"sessions/app/account.go":     `package app; func (v *AccountSessions) Rename() { v.svc.record(session) }`,
		"sessions/app/children.go":    `package app; func (c *Children) Rename() { c.sessions.record(session) }`,
		"sessions/app/keep.go":        `package app; func (s *Service) Keep() { s.commit(id, edit); ledger.record(id); watches.record(id); s.recorded(id) }`,
		"sessions/app/rename.go":      `package app; func (s *Service) Rename() { session, _ := s.recorded(id); s.record(session) }`,
		"sessions/app/rename_test.go": `package app; func TestRename() { s.record(session) }`,
	})
	want := []string{
		"sessions/app/account.go saves a whole session",
		"sessions/app/children.go saves a whole session",
		"sessions/app/rename.go saves a whole session",
	}
	if got := wholeSessionsSaved(t, root); !slices.EqualFunc(got, want, strings.HasPrefix) {
		t.Fatalf("saw %q, want %q", got, want)
	}
}

// wholeSave is `record` of the sessions' service, which its own methods call
// `s`, and the two types that hold one `svc` and `sessions`.
var wholeSave = regexp.MustCompile(`(^|\.)(s|svc|sessions)\.record$`)

// wholeSessionsSaved says which commands of the sessions under root, which is
// `internal/`, save the session as they read it.
func wholeSessionsSaved(t *testing.T, root string) []string {
	t.Helper()
	var saves []string
	for _, path := range goFilesUnder(t, filepath.Join(root, "sessions/app")) {
		if strings.HasSuffix(path, "_test.go") || filepath.Base(path) == "create.go" {
			continue
		}
		file, err := parser.ParseFile(token.NewFileSet(), path, nil, parser.SkipObjectResolution)
		if err != nil {
			t.Fatal(err)
		}
		rel, _ := filepath.Rel(root, path)
		ast.Inspect(file, func(node ast.Node) bool {
			if called, ok := node.(*ast.SelectorExpr); ok && wholeSave.MatchString(typeName(called)) {
				saves = append(saves, filepath.ToSlash(rel)+" saves a whole session, over what was written since it was read: save the edit alone, with decide or changeWindows")
			}
			return true
		})
	}
	return saves
}
