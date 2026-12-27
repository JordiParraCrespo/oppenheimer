// Package arch enforces the dependency rules of the hexagon the same way
// apps/api's dependency-cruiser does: a test that fails when an import
// crosses a boundary it must not.
//
// The shared toolkit lives in packages/go/* and is importable from any
// layer that the table below allows; the bounded contexts live under
// internal/ and may never import each other.
//
//   - `<ctx>/domain` imports only core/problem, auth/scope, the pure helpers
//     core/wiretext and core/batch, and the scope catalog.
//   - `<ctx>/app` adds auth (the Principal) and core — never an adapter,
//     never another context.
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
//     shared module.
//   - `server` and `config` (the composition root) may import anything, and
//     so may `cli`, which is the composition root of the subcommands.
//   - `daemon` is `runner run`: it is handed the contexts, so it imports their
//     modules and services and never a composition root. `cli` builds it.
//   - `layout` (where the runner keeps things) and `localapi` (what is said on
//     its local socket) sit under both, and import neither.
//   - `command` is the command line: it imports the composition roots and a
//     context's domain types, never an app or an adapter, and only
//     `cmd/runner` imports it.
package arch

import (
	"go/parser"
	"go/token"
	"os"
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

var contexts = []string{"apikeys", "desktop", "devices", "host", "pairing", "ports", "service", "sessions", "telegram", "updates", "whatsapp"}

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
	root, err := filepath.Abs("..")
	if err != nil {
		t.Fatal(err)
	}
	var violations []string
	err = filepath.WalkDir(root, func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") {
			return err
		}
		rel, _ := filepath.Rel(root, path)
		pkg := filepath.ToSlash(filepath.Dir(rel))
		f, err := parser.ParseFile(token.NewFileSet(), path, nil, parser.ImportsOnly)
		if err != nil {
			return err
		}
		for _, imp := range f.Imports {
			target := strings.Trim(imp.Path.Value, `"`)
			var reason string
			test := strings.HasSuffix(path, "_test.go")
			switch {
			case strings.HasPrefix(target, modulePrefix):
				reason = violatesInternal(pkg, strings.TrimPrefix(target, modulePrefix))
				if test && reason != "" && sameContext(pkg, strings.TrimPrefix(target, modulePrefix)) {
					reason = ""
				}
			case strings.HasPrefix(target, sharedPrefix):
				if !test {
					reason = violatesShared(pkg, strings.TrimPrefix(target, sharedPrefix))
				}
			default:
				reason = violatesConfined(pkg, target)
			}
			if reason != "" {
				violations = append(violations, rel+" imports "+target+": "+reason)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, v := range violations {
		t.Error(v)
	}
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
		if to == "core/problem" || to == "auth/scope" || to == "core/wiretext" || to == "core/batch" {
			return ""
		}
		return "domain may only use core/problem, auth/scope, core/wiretext and core/batch from the shared toolkit"
	case "app":
		if to == "auth" || to == "auth/scope" || strings.HasPrefix(to, "core/") {
			return ""
		}
		return "app may only use auth and core from the shared toolkit"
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
		if to == "command" || to == "cli" || to == "daemon" || to == "server" || to == "config" || (toCtx != "" && toLayer == "domain") {
			return ""
		}
		return "the command line may only import the composition roots and a context's domain"

	case from == "daemon" && slices.Contains([]string{"cli", "server", "config"}, to):
		return "the daemon is handed what it runs on, and never imports a composition root"

	case from == "doctor":
		if to == "layout" || (toCtx != "" && (toLayer == "domain" || toLayer == "app")) {
			return ""
		}
		return "the doctor reads the contexts through their use cases, and is run by whoever wires it"

	case from == "layout" || from == "localapi":
		if toCtx != "" && (toLayer == "domain" || toLayer == "app") {
			return ""
		}
		return "layout and localapi sit under the composition roots and the daemon, and import neither"

	case fromCtx != "" && slices.Contains([]string{"cli", "daemon", "doctor", "layout", "localapi"}, to):
		return "a context is handed what it needs by whoever wires it"

	case isWire(from):
		if isWire(to) || to == "scopes" || (toCtx != "" && toLayer == "domain") {
			return ""
		}
		return "a wire package may only import another wire package and a context's domain"

	case fromLayer == "domain":
		if to == "scopes" {
			return ""
		}
		return "domain must stay free of infrastructure"

	case fromLayer == "app":
		if toCtx == fromCtx && strings.HasSuffix(to, "/domain") {
			return ""
		}
		if to == "scopes" {
			return ""
		}
		return "app may only import its domain and the scope catalog"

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
		if toCtx == fromCtx && strings.HasPrefix(to, fromCtx+"/adapters/ws") && strings.HasPrefix(from, fromCtx+"/adapters/http") {
			// The REST adapter reuses the wire struct so both surfaces match.
			return ""
		}
		if to == "scopes" {
			return ""
		}
		return "adapters may only import their own context and the shared toolkit"

	case fromLayer == "" && fromCtx != "":
		// module.go: the context's own wiring.
		if toCtx == fromCtx || to == "scopes" || isWire(to) {
			return ""
		}
		return "a module wires only its own context"
	}
	return ""
}

// split turns `apikeys/adapters/http` into ("apikeys", "adapters/http") and a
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
