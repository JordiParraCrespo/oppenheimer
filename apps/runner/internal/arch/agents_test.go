package arch

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"maps"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// What the runner knows of one coding agent lives in that agent's folder,
// `sessions/adapters/agents/<agent>`, and everything else asks it. Without a
// check it spreads: one agent was once a dozen files, and adding one meant
// knowing all of them. These two tests hold what has moved, and count down
// what has not.

// agentsDeclaredIn is where the agents are declared, which names them all.
const agentsDeclaredIn = "sessions/domain/session.go"

// agentList is the one list of the agents' conversation readers, which names
// each of them for good.
const agentList = "sessions/adapters/transcript/agents.go"

// agentNamesLeft is how often each file outside an agent's folder still
// names one: a `domain.Agent<Name>` constant or the agent's id as a string.
// It only gets shorter: a new name belongs in the agent's folder.
var agentNamesLeft = map[string]int{
	"cli/agent_homes.go":                         5,
	"cli/app.go":                                 1,
	"cli/link.go":                                1,
	"cli/link_cloud.go":                          3,
	"cli/link_cloud_antigravity.go":              2,
	"cli/link_cloud_codex.go":                    1,
	"cli/mcp.go":                                 1,
	"command/sessions_create.go":                 1,
	"host/adapters/system/claude_help.go":        1,
	"host/app/bot_turn.go":                       1,
	"host/domain/facts.go":                       11,
	"sessions/adapters/agentmodel/agentmodel.go": 1,
	"sessions/adapters/agenttrust/agenttrust.go": 3,
	"sessions/adapters/agenttrust/codex.go":      1,
	"sessions/adapters/cloud/cloud.go":           1,
	"sessions/adapters/cloud/codex.go":           2,
	"sessions/adapters/cloud/reply.go":           1,
	"sessions/app/children.go":                   1,
	"sessions/app/conversations.go":              1,
	"sessions/app/create.go":                     1,
	"sessions/app/service.go":                    1,
	"sessions/domain/briefing.go":                3,
	"sessions/domain/launch.go":                  5,
}

// agentFilesLeft are the files of the shared adapters that are one agent's,
// still to move to its folder with their tests. It only gets shorter.
var agentFilesLeft = []string{
	"sessions/adapters/agentmodel/zcode.go",
	"sessions/adapters/agenttrust/antigravity.go",
	"sessions/adapters/agenttrust/codex.go",
	"sessions/adapters/manifest/manifests/antigravity.json",
	"sessions/adapters/manifest/manifests/claude.json",
	"sessions/adapters/manifest/manifests/codex.json",
	"sessions/adapters/manifest/manifests/fx.json",
	"sessions/adapters/manifest/manifests/grok.json",
	"sessions/adapters/manifest/manifests/hermes.json",
	"sessions/adapters/manifest/manifests/muse.json",
	"sessions/adapters/manifest/manifests/omp.json",
	"sessions/adapters/manifest/manifests/opencode.json",
	"sessions/adapters/manifest/manifests/pi.json",
	"sessions/adapters/manifest/manifests/zcode.json",
	"sessions/adapters/transcript/antigravity.go",
	"sessions/adapters/transcript/claude.go",
	"sessions/adapters/transcript/claude_agent.go",
	"sessions/adapters/transcript/claude_chat.go",
	"sessions/adapters/transcript/claude_page.go",
	"sessions/adapters/transcript/claude_subagents.go",
	"sessions/adapters/transcript/claude_usage.go",
	"sessions/adapters/transcript/codex.go",
	"sessions/adapters/transcript/codex_subagents.go",
	"sessions/adapters/transcript/codex_usage.go",
	"sessions/adapters/transcript/grok.go",
	"sessions/adapters/transcript/hermes.go",
	"sessions/adapters/transcript/opencode.go",
	"sessions/adapters/transcript/opencode_api.go",
	"sessions/adapters/transcript/opencode_shape.go",
	"sessions/adapters/transcript/zcode.go",
}

func TestAgentsAreNamedOnlyInTheirFolders(t *testing.T) {
	names, ids := declaredAgents(t)
	found := map[string]int{}
	walkSource(t, func(rel string, file *ast.File) {
		if rel == agentsDeclaredIn || rel == agentList || strings.HasPrefix(rel, agentFolders) {
			return
		}
		ast.Inspect(file, func(node ast.Node) bool {
			switch n := node.(type) {
			case *ast.ImportSpec:
				return false
			case *ast.Ident:
				if names[n.Name] {
					found[rel]++
				}
			case *ast.BasicLit:
				if text, err := strconv.Unquote(n.Value); err == nil && n.Kind == token.STRING && ids[text] {
					found[rel]++
				}
			}
			return true
		})
	})
	for _, rel := range slices.Sorted(maps.Keys(found)) {
		if got, want := found[rel], agentNamesLeft[rel]; got > want {
			t.Errorf("%s names a coding agent %d times, %d allowed: put what one agent does in %s<agent>, and ask for it there", rel, got, want, agentFolders)
		}
	}
	for _, rel := range slices.Sorted(maps.Keys(agentNamesLeft)) {
		if got, want := found[rel], agentNamesLeft[rel]; got < want {
			t.Errorf("%s names a coding agent %d times, down from %d: lower it in agentNamesLeft, so it cannot come back", rel, got, want)
		}
	}
}

func TestSharedAdaptersKeepNoFileOfOneAgent(t *testing.T) {
	_, ids := declaredAgents(t)
	var found []string
	for _, adapter := range agentReaders {
		err := filepath.WalkDir(filepath.Join("..", adapter), func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if d.IsDir() {
				if d.Name() == "testdata" {
					return fs.SkipDir
				}
				return nil
			}
			if strings.HasSuffix(path, "_test.go") {
				return nil
			}
			agent, _, _ := strings.Cut(strings.TrimSuffix(d.Name(), filepath.Ext(path)), "_")
			if ids[agent] {
				rel, _ := filepath.Rel("..", path)
				found = append(found, filepath.ToSlash(rel))
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	for _, file := range found {
		if !slices.Contains(agentFilesLeft, file) {
			t.Errorf("%s is one coding agent's: it belongs in %s<agent>", file, agentFolders)
		}
	}
	for _, file := range agentFilesLeft {
		if !slices.Contains(found, file) {
			t.Errorf("%s has moved: take it out of agentFilesLeft, so it cannot come back", file)
		}
	}
}

// declaredAgents is the name of each coding agent's constant and its id. The
// blank terminal is no coding agent, so the shell is left out.
func declaredAgents(t *testing.T) (names, ids map[string]bool) {
	t.Helper()
	file, err := parser.ParseFile(token.NewFileSet(), filepath.Join("..", agentsDeclaredIn), nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	names, ids = map[string]bool{}, map[string]bool{}
	ast.Inspect(file, func(node ast.Node) bool {
		spec, ok := node.(*ast.ValueSpec)
		if !ok || len(spec.Values) != 1 {
			return true
		}
		if typ, ok := spec.Type.(*ast.Ident); !ok || typ.Name != "Agent" {
			return true
		}
		value, ok := spec.Values[0].(*ast.BasicLit)
		if !ok {
			return true
		}
		if id, err := strconv.Unquote(value.Value); err == nil && id != "shell" {
			names[spec.Names[0].Name], ids[id] = true, true
		}
		return true
	})
	if len(ids) < 2 {
		t.Fatalf("found %d agents in %s; the parse is broken, not the agents", len(ids), agentsDeclaredIn)
	}
	return names, ids
}

// walkSource gives visit every file the runner is built from under
// `internal/`, tests and generated files left out.
func walkSource(t *testing.T, visit func(rel string, file *ast.File)) {
	t.Helper()
	err := filepath.WalkDir("..", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") ||
			strings.HasSuffix(path, "_test.go") || strings.HasSuffix(path, ".gen.go") {
			return err
		}
		file, err := parser.ParseFile(token.NewFileSet(), path, nil, parser.SkipObjectResolution)
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel("..", path)
		visit(filepath.ToSlash(rel), file)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}
