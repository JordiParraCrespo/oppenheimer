// Package arch enforces the dependency rules of the hexagon the same way
// apps/api's dependency-cruiser does: a test that fails when an import
// crosses a boundary it must not.
//
// The shared toolkit lives in packages/go/* and is importable from any
// layer that the table below allows; the bounded contexts live under
// internal/ and may never import each other.
//
//   - `<ctx>/domain` imports only core/problem and the pure helpers
//     core/wiretext and core/batch. Of the standard library it takes no
//     package that is there to reach a disk, a process, the network or a
//     database (reaching).
//   - `<ctx>/app` adds the rest of core — never an adapter, never another
//     context. Of the standard library it takes nothing that starts a
//     process, speaks HTTP, mail or TLS, or opens a database
//     (leftToAdapters); the disk and `net` it may use. Somebody else's module
//     is for neither, but for waitsForGoroutines in an app.
//   - `<ctx>/adapters/*` import their own context's app and domain, the wire
//     packages and any packages/go module — never another context, never the
//     composition root.
//   - The wire packages, `link` and `direct`, are transport, not contexts: they
//     import each other, a context's domain types the protocol carries, and
//     the shared toolkit — never a context's app or adapters.
//   - A coding agent's folder, `sessions/adapters/agents/<agent>`, imports the
//     contracts it is written to (agentContracts) and never another agent;
//     the adapters that ask the agents (agentReaders) import their folders.
//   - `<ctx>/module.go` wires only its own context, and hands its link adapter
//     out as a wire package's Route.
//   - A test is held to its package's rules, except that it may import
//     anything in its own context (the fakes, the adapters it drives) and any
//     shared module. What it reads a fixture or checks an answer with, the
//     standard library or somebody else's module, is not looked at, unless
//     the module is one of confined.
//   - `cli` is the composition root and may import anything but an adapter
//     (modules_test.go).
//   - `daemon` is `runner run`: it is handed the contexts, so it imports their
//     modules and services and never the composition root. `cli` builds it.
//   - `doctor` reads the contexts through their use cases.
//   - `layout` (where the runner keeps things) and `localapi` (what is said on
//     its local socket) sit under both, and import neither.
//   - `config` reads the environment, and imports a context's domain at most.
//   - `command` is the command line: it imports the composition root and a
//     context's domain types, never an app or an adapter, and only
//     `cmd/runner` imports it.
//   - A package that none of these is about fails: it could import anything.
package arch

import (
	"go/ast"
	"go/parser"
	"go/token"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

const (
	modulePrefix = "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/"
	sharedPrefix = "github.com/jordiparracrespo/oppenheimer/packages/go/"
)

// wire are the transport packages a context's link adapter speaks through.
var wire = []string{"link", "direct"}

var contexts = []string{"desktop", "devices", "host", "pairing", "ports", "service", "sessions", "telegram", "updates", "whatsapp"}

// around are the packages that are neither a context nor the wire: the
// composition root, what it builds and reads, the command line and these tests.
var around = []string{"arch", "cli", "command", "config", "daemon", "doctor", "layout", "localapi"}

// reaching are the packages of the standard library that no domain imports, by
// the beginning of their path.
var reaching = []string{"crypto/tls", "database/", "io/ioutil", "log/syslog", "net", "os", "syscall"}

// allowedUnderNet are the ones that it may: three open nothing, and
// reachingNames looks at what a domain uses of net/http.
var allowedUnderNet = []string{"net/http", "net/mail", "net/netip", "net/url"}

// leftToAdapters are the packages of the standard library that no app imports,
// by the beginning of their path: what they start or reach is behind a port.
var leftToAdapters = []string{"crypto/tls", "database/", "net/http", "net/rpc", "net/smtp", "os/exec"}

// waitsForGoroutines is the one module from outside that an app may import: it
// reaches nothing, and each in sessions/app needs its errgroup.
const waitsForGoroutines = "golang.org/x/sync/"

const (
	// agentFolders holds one package per coding agent.
	agentFolders = "sessions/adapters/agents/"
)

// agentContracts are what an agent's folder is written to, each asked for by
// the shared adapter it sits under.
var agentContracts = []string{
	"sessions/adapters/agentmodel/setting", "sessions/adapters/agenttrust/trust",
	"sessions/adapters/transcript/chat", "sessions/adapters/transcript/parts",
}

// agentReaders are the shared adapters that ask the coding agents.
var agentReaders = []string{
	"sessions/adapters/agentmodel", "sessions/adapters/agenttrust",
	"sessions/adapters/manifest", "sessions/adapters/transcript",
}

// confined lists third-party modules only the named packages may import:
// the adapters that own the systems they speak to. whatsmeow is an unofficial
// WhatsApp client, and keeping it (and the SQLite driver its store needs) in
// one adapter is what keeps replacing it one package's work. Antigravity's,
// Hermes' and ZCode's conversations are read out of their SQLite databases.
// purego calls macOS frameworks from a binary built without cgo; only the
// CoreGraphics pointer reader needs one.
var confined = map[string][]string{
	"github.com/ebitengine/purego": {"desktop/adapters/coregraphics"},
	"go.mau.fi/":                   {"whatsapp/adapters/whatsmeow"},
	"modernc.org/sqlite":           {"whatsapp/adapters/whatsmeow", "sessions/adapters/agents/antigravity", "sessions/adapters/agents/hermes", "sessions/adapters/agents/zcode"},
}

func TestImportBoundaries(t *testing.T) {
	for _, violation := range violationsUnder(t, "..") {
		t.Error(violation)
	}
}

// The runner keeps every rule, so a walk that looks at nothing passes there.
func TestTheWalkSeesABreach(t *testing.T) {
	root := t.TempDir()
	writeFiles(t, root, map[string]string{
		"billing/domain/bill.go":       `package domain`,
		"billing/domain/invoice.go":    `package domain`,
		"sessions/domain/plan.go":      `package domain; import _ "os/exec"`,
		"sessions/domain/plan_test.go": `package domain; import _ "os/exec"; import "net/http"; var get = http.Get`,
		"updates/domain/feed.go":       `package domain; import "net/http"; var get = http.Get`,
	})
	want := []string{
		"internal/billing/domain is in no rule",
		"sessions/domain/plan.go imports os/exec",
		"updates/domain/feed.go uses http.Get",
	}
	if got := violationsUnder(t, root); !slices.EqualFunc(got, want, strings.HasPrefix) {
		t.Fatalf("saw %q, want %q", got, want)
	}
}

// violationsUnder says what the Go files under root, which is `internal/`,
// import and use against the rules above.
func violationsUnder(t *testing.T, root string) []string {
	t.Helper()
	var violations []string
	for _, file := range goFilesUnder(t, root) {
		rel, _ := filepath.Rel(root, file)
		rel = filepath.ToSlash(rel)
		pkg, isTest := path.Dir(rel), strings.HasSuffix(rel, "_test.go")
		if !isHeld(pkg) {
			violations = append(violations, "internal/"+pkg+" is in no rule of arch_test.go, so nothing checks what it imports: add a new context to `contexts`, and keep what is in one to domain, app, adapters/<kind> and module.go")
			continue
		}
		f, err := parser.ParseFile(token.NewFileSet(), file, nil, parser.SkipObjectResolution)
		if err != nil {
			t.Fatal(err)
		}
		for _, imp := range f.Imports {
			target := strings.Trim(imp.Path.Value, `"`)
			if reason := violates(pkg, target, isTest); reason != "" {
				violations = append(violations, rel+" imports "+target+": "+reason)
			}
		}
		if isTest || !isInADomain(rel) {
			continue
		}
		for _, name := range reachingNames(f) {
			violations = append(violations, rel+" uses "+name+": a domain takes the statuses of net/http and what path/filepath does without a disk, and an adapter does the rest behind a port as in updates/app/ports.go")
		}
	}
	// A package that no rule knows is there once for each of its files.
	return slices.Compact(violations)
}

// onDisk are the functions of path/filepath that ask the disk.
var onDisk = []string{"Abs", "EvalSymlinks", "Glob", "Walk", "WalkDir"}

// reachingNames lists what file uses of the two packages that are a domain's in
// part: a catalog entry carries its status, and a layout is worked out from the
// text of a path. Through the rest of them it reaches as far as through `net`
// and `os`.
func reachingNames(file *ast.File) []string {
	var names []string
	for _, name := range namesFrom(file, "net/http") {
		if !strings.HasPrefix(name, "Status") {
			names = append(names, "http."+name)
		}
	}
	for _, name := range namesFrom(file, "path/filepath") {
		if slices.Contains(onDisk, name) {
			names = append(names, "filepath."+name)
		}
	}
	return names
}

func TestReachingNamesAreSeen(t *testing.T) {
	for _, c := range []struct {
		pkg, body string
		want      []string
	}{
		{`"net/http"`, `var e = problem.New("A_001", http.StatusNotFound, "Gone")`, nil},
		{`"net/http"`, `func f() { http.Get("a") }`, []string{"http.Get"}},
		{`web "net/http"`, `func f(r *web.Request) int { return web.StatusOK }`, []string{"http.Request"}},
		{`"path/filepath"`, `var p = filepath.Join("a", "b")`, nil},
		{`"path/filepath"`, `var p, err = filepath.EvalSymlinks("a")`, []string{"filepath.EvalSymlinks"}},
		{`"path/filepath"`, `var p, err = filepath.Abs("a")`, []string{"filepath.Abs"}},
		{`"path/filepath"`, `var p, err = filepath.Glob("a/*")`, []string{"filepath.Glob"}},
		{`"path/filepath"`, `var err = filepath.Walk("a", nil)`, []string{"filepath.Walk"}},
		{`"path/filepath"`, `var err = filepath.WalkDir("a", nil)`, []string{"filepath.WalkDir"}},
	} {
		file, err := parser.ParseFile(token.NewFileSet(), "p.go", "package p\nimport "+c.pkg+"\n"+c.body, parser.SkipObjectResolution)
		if err != nil {
			t.Fatal(err)
		}
		if got := reachingNames(file); !slices.Equal(got, c.want) {
			t.Errorf("%s: saw %q, want %q", c.body, got, c.want)
		}
	}
}

// Each row is an import somebody could write, beside it the one that has to
// stay allowed.
func TestTheRulesSeeABreach(t *testing.T) {
	const jwt = "github.com/golang-jwt/jwt/v5"
	for _, c := range []struct {
		from, target string
		test         bool
		refused      bool
	}{
		{from: "sessions/domain", target: "os/exec", refused: true},
		{from: "updates/domain", target: "os", refused: true},
		{from: "host/domain", target: "os/user", refused: true},
		{from: "ports/domain", target: "net", refused: true},
		{from: "pairing/domain", target: "net/smtp", refused: true},
		{from: "pairing/domain", target: "crypto/tls", refused: true},
		{from: "host/domain", target: "database/sql", refused: true},
		{from: "updates/domain", target: "io/ioutil", refused: true},
		{from: "service/domain", target: "log/syslog", refused: true},
		{from: "service/domain", target: "syscall", refused: true},
		{from: "ports/domain", target: "net/netip"},
		{from: "sessions/domain", target: "net/http"},
		{from: "sessions/domain", target: "net/mail"},
		{from: "sessions/domain", target: "net/url"},
		{from: "sessions/domain", target: "path/filepath"},
		{from: "updates/adapters/binaries", target: "os/exec"},
		{from: "host/app", target: "os"},
		{from: "ports/app", target: "net"},
		{from: "updates/app", target: "os/exec", refused: true},
		{from: "telegram/app", target: "net/http", refused: true},
		{from: "sessions/app", target: "database/sql", refused: true},
		{from: "pairing/app", target: "crypto/tls", refused: true},
		{from: "pairing/app", target: "net/rpc", refused: true},
		{from: "pairing/app", target: "net/smtp", refused: true},
		{from: "updates/app", target: "os/exec", test: true},
		{from: "whatsapp/domain", target: "os", test: true},

		{from: "pairing/domain", target: jwt, refused: true},
		{from: "pairing/app", target: "golang.org/x/crypto/ssh", refused: true},
		{from: "pairing/app", target: jwt, test: true},
		{from: "sessions/app", target: "golang.org/x/sync/errgroup"},
		{from: "sessions/domain", target: "golang.org/x/sync/errgroup", refused: true},
		{from: "pairing/adapters/token", target: jwt},
		{from: "cli", target: jwt},

		{from: "cli", target: "modernc.org/sqlite", refused: true},
		{from: "cli", target: "modernc.org/sqlite", test: true, refused: true},
		{from: "telegram/adapters/botapi", target: "go.mau.fi/whatsmeow", refused: true},
		{from: "whatsapp/adapters/whatsmeow", target: "go.mau.fi/whatsmeow"},

		{from: "sessions/domain", target: sharedPrefix + "execx", refused: true},
		{from: "sessions/domain", target: sharedPrefix + "execx", test: true},
		{from: "sessions/domain", target: sharedPrefix + "core/problem"},
		{from: "sessions/app", target: modulePrefix + "host/domain", refused: true},
		{from: "sessions/app", target: modulePrefix + "host/domain", test: true, refused: true},
		{from: "sessions/app", target: modulePrefix + "sessions/adapters/tmux", refused: true},
		{from: "sessions/app", target: modulePrefix + "sessions/adapters/tmux", test: true},
		{from: "sessions/app", target: modulePrefix + "sessions/domain"},
		{from: "sessions/app", target: modulePrefix + "layout", refused: true},
		{from: "sessions", target: modulePrefix + "sessions/adapters/tmux"},
		{from: "sessions", target: modulePrefix + "link"},
		{from: "sessions", target: modulePrefix + "host/app", refused: true},
		{from: "link", target: modulePrefix + "sessions/domain"},
		{from: "link", target: modulePrefix + "sessions/app", refused: true},

		{from: "cli", target: modulePrefix + "daemon"},
		{from: "cli", target: modulePrefix + "command", refused: true},
		{from: "daemon", target: modulePrefix + "sessions"},
		{from: "daemon", target: modulePrefix + "cli", refused: true},
		{from: "doctor", target: modulePrefix + "host/app"},
		{from: "doctor", target: modulePrefix + "host/adapters/system", refused: true},
		{from: "layout", target: modulePrefix + "daemon", refused: true},
		{from: "localapi", target: modulePrefix + "sessions/domain"},
		{from: "localapi", target: modulePrefix + "cli", refused: true},
		{from: "config", target: modulePrefix + "sessions/domain"},
		{from: "config", target: modulePrefix + "sessions/app", refused: true},
		{from: "config", target: modulePrefix + "layout", refused: true},
		{from: "command", target: modulePrefix + "sessions/domain"},
		{from: "command", target: modulePrefix + "sessions/app", refused: true},
	} {
		if reason := violates(c.from, c.target, c.test); (reason != "") != c.refused {
			t.Errorf("%s importing %s (test: %t): refused with %q, want refused %t", c.from, c.target, c.test, reason, c.refused)
		}
	}
}

func TestAPackageNoRuleIsAboutIsSeen(t *testing.T) {
	for pkg, held := range map[string]bool{
		"billing":              false,
		"billing/domain":       false,
		"sessions/util":        false,
		"sessions/domain/plan": false,
		"sessions/adapters":    false,
		"sessions":             true,
		"sessions/domain":      true,
		"sessions/app":         true,
		"link/linktest":        true,
		"config":               true,
		agentFolders + "codex": true,
	} {
		if got := isHeld(pkg); got != held {
			t.Errorf("internal/%s: held %t, want %t", pkg, got, held)
		}
	}
}

const layersHeading = "## Layers and the rule between them"

// A person looks up in ARCHITECTURE.md what a package may import, so a package
// that this file knows by its name has a row there.
func TestEveryPackageAroundTheContextsHasARow(t *testing.T) {
	for _, pkg := range withoutARow(readFile(t, "../../ARCHITECTURE.md")) {
		t.Errorf("internal/%s has no row in ARCHITECTURE.md, %q: say there what it may import, as violatesInternal has it", pkg, layersHeading)
	}
}

func TestAPackageWithoutARowIsSeen(t *testing.T) {
	got := withoutARow("| `arch` | tests |\n\n" + layersHeading + "\n\n| Layer | May import |\n| --- | --- |\n" +
		"| wire (`link`) | `direct` |\n| `cli` | everything |\n| doctor | `layout` |\n\n## Accounts\n\n| `config` | one |\n")
	if want := []string{"arch", "command", "config", "daemon", "doctor", "layout", "localapi", "direct"}; !slices.Equal(got, want) {
		t.Fatalf("saw %q, want %q", got, want)
	}
}

// withoutARow lists the packages around the contexts that the table of layers
// in document names in no first cell.
func withoutARow(document string) []string {
	_, section, _ := strings.Cut(document, layersHeading+"\n")
	section, _, _ = strings.Cut(section, "\n## ")
	var layers string
	for line := range strings.Lines(section) {
		if row, ok := strings.CutPrefix(line, "|"); ok {
			layer, _, _ := strings.Cut(row, "|")
			layers += layer
		}
	}
	return slices.DeleteFunc(slices.Concat(around, wire), func(pkg string) bool {
		return strings.Contains(layers, "`"+pkg+"`")
	})
}

func TestOnlyADomainIsTakenForOne(t *testing.T) {
	for file, want := range map[string]bool{
		"sessions/domain/errors.go":      true,
		"sessions/adapters/tmux/tmux.go": false,
		"cli/delegate.go":                false,
	} {
		if got := isInADomain(file); got != want {
			t.Errorf("%s in a domain: %t, want %t", file, got, want)
		}
	}
}

// violates says why a file of package from, a test or not, may not import
// target, and nothing where it may.
func violates(from, target string, test bool) string {
	switch {
	case strings.HasPrefix(target, modulePrefix):
		to := strings.TrimPrefix(target, modulePrefix)
		if test && sameContext(from, to) {
			return ""
		}
		return violatesInternal(from, to)
	case strings.HasPrefix(target, sharedPrefix):
		if test {
			return ""
		}
		return violatesShared(from, strings.TrimPrefix(target, sharedPrefix))
	}
	if reason := violatesConfined(from, target); reason != "" || test {
		return reason
	}
	return violatesOutside(from, target)
}

// violatesOutside keeps the layers that decide free of what they would have
// to be tested with: a disk, a network, somebody else's module.
func violatesOutside(from, to string) string {
	_, layer := split(from)
	if layer != "domain" && layer != "app" {
		return ""
	}
	if layer == "app" && strings.HasPrefix(to, waitsForGoroutines) {
		return ""
	}
	// Only a module's path begins with the name of a site.
	if site, _, _ := strings.Cut(to, "/"); strings.Contains(site, ".") {
		return "somebody else's module belongs in an adapter, behind a port as in updates/app/ports.go"
	}
	isIn := func(starts []string) bool {
		return slices.ContainsFunc(starts, func(start string) bool { return strings.HasPrefix(to, start) })
	}
	if layer == "domain" && isIn(reaching) && !slices.Contains(allowedUnderNet, to) {
		return "a domain decides on what it is handed: read, dial or run it in an adapter, behind a port as in updates/app/ports.go"
	}
	if layer == "app" && isIn(leftToAdapters) {
		return "an app asks a port: start the process, or open the connection or the database, in an adapter as in updates/adapters/binaries"
	}
	return ""
}

// violatesConfined keeps a confined third-party module in its packages.
func violatesConfined(from, to string) string {
	for prefix, owners := range confined {
		if strings.HasPrefix(to, prefix) && !slices.Contains(owners, from) {
			return "only " + strings.Join(owners, ", ") + " may import " + prefix
		}
	}
	return ""
}

// violatesShared decides which packages/go modules a layer may use.
func violatesShared(from, to string) string {
	_, layer := split(from)
	switch layer {
	case "domain":
		if to == "core/problem" || to == "core/wiretext" || to == "core/batch" {
			return ""
		}
		return "domain may only use core/problem, core/wiretext and core/batch from the shared toolkit"
	case "app":
		if strings.HasPrefix(to, "core/") {
			return ""
		}
		return "app may only use core from the shared toolkit"
	}
	return ""
}

// violatesInternal decides which internal packages a layer may use.
func violatesInternal(from, to string) string {
	fromCtx, fromLayer := split(from)
	toCtx, toLayer := split(to)

	switch {
	case to == "command" && from != "command":
		return "only cmd/runner may import the command line"

	case from == "command":
		if to == "command" || to == "cli" || to == "daemon" || (toCtx != "" && toLayer == "domain") {
			return ""
		}
		return "the command line may only import the composition root and a context's domain"

	case from == "daemon" && to == "cli":
		return "the daemon is handed what it runs on, and never imports the composition root"

	case from == "doctor":
		if to == "layout" || (toCtx != "" && (toLayer == "domain" || toLayer == "app")) {
			return ""
		}
		return "the doctor reads the contexts through their use cases, and is run by whoever wires it"

	case from == "layout" || from == "localapi":
		if toCtx != "" && (toLayer == "domain" || toLayer == "app") {
			return ""
		}
		return "layout and localapi sit under the composition root and the daemon, and import neither"

	case from == "config":
		if toCtx != "" && toLayer == "domain" {
			return ""
		}
		return "config is handed the names of the variables to read, as Shell is, and imports no more than a context's domain"

	case fromCtx != "" && slices.Contains([]string{"cli", "daemon", "doctor", "layout", "localapi"}, to):
		return "a context is handed what it needs by whoever wires it"

	case isWire(from):
		if isWire(to) || (toCtx != "" && toLayer == "domain") {
			return ""
		}
		return "a wire package may only import another wire package and a context's domain"

	case fromLayer == "domain":
		return "domain must stay free of infrastructure"

	case fromLayer == "app":
		if toCtx == fromCtx && strings.HasSuffix(to, "/domain") {
			return ""
		}
		return "app may only import its domain"

	case strings.HasPrefix(fromLayer, "adapters/"):
		if toCtx == fromCtx && !strings.Contains(strings.TrimPrefix(to, fromCtx+"/"), "adapters/") {
			return ""
		}
		if isWire(to) {
			return ""
		}
		if slices.Contains(agentContracts, to) && (strings.HasPrefix(from, agentFolders) || from == path.Dir(to) || strings.HasPrefix(from, path.Dir(to)+"/")) {
			return ""
		}
		if strings.HasPrefix(to, agentFolders) && slices.Contains(agentReaders, from) {
			return ""
		}
		return "adapters may only import their own context and the shared toolkit"

	case fromLayer == "" && fromCtx != "":
		// module.go: the context's own wiring.
		if toCtx == fromCtx || isWire(to) {
			return ""
		}
		return "a module wires only its own context"
	}
	return ""
}

// isHeld reports whether some rule here is about pkg. A context that no list
// names has none, and neither has a folder of a context that is no layer.
func isHeld(pkg string) bool {
	name, _, _ := strings.Cut(pkg, "/")
	if !isContext(name) {
		return isWire(pkg) || slices.Contains(around, name)
	}
	_, layer := split(pkg)
	return layer == "" || layer == "domain" || layer == "app" || strings.HasPrefix(layer, "adapters/")
}

func isInADomain(file string) bool {
	_, layer := split(path.Dir(file))
	return layer == "domain"
}

// split turns `sessions/adapters/git` into ("sessions", "adapters/git") and a
// non-context package into ("", "").
func split(pkg string) (ctx, layer string) {
	parts := strings.SplitN(pkg, "/", 2)
	if !isContext(parts[0]) {
		return "", ""
	}
	if len(parts) == 1 {
		return parts[0], ""
	}
	return parts[0], parts[1]
}

// sameContext reports whether from and to sit in one context. A test may use
// its own context's adapters and fakes, never another context's.
func sameContext(from, to string) bool {
	fromCtx, _ := split(from)
	toCtx, _ := split(to)
	return fromCtx != "" && fromCtx == toCtx
}

// isWire reports whether pkg is a wire package or one of its subpackages.
func isWire(pkg string) bool {
	return slices.Contains(wire, strings.SplitN(pkg, "/", 2)[0])
}

func isContext(name string) bool {
	for _, c := range contexts {
		if c == name {
			return true
		}
	}
	return false
}
