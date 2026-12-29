package arch

import (
	"maps"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// The error catalog is this service's public contract: a code is a stable
// identifier a client branches on and a row on the docs site. Nothing stops a
// second context from reusing `SESS_001` by copy-paste, or a new code from
// never reaching the reference page, so the first test here does. The catalog
// is package-level values with no registry to hook into, so the source is what
// gets walked.

var catalogEntry = regexp.MustCompile(`problem\.New\("([A-Z][A-Z0-9_]*)"`)

// docsPage is the reference every `type` URI resolves to.
const docsPage = "../../../docs/docs/errors.md"

func TestTheErrorCatalogKeepsItsRules(t *testing.T) {
	codes := catalogCodes(t, "..")
	if len(codes) == 0 {
		t.Fatal("no catalog entries found; the walk is broken, not the catalog")
	}
	for _, violation := range catalogViolations(codes, readFile(t, docsPage)) {
		t.Error(violation)
	}
}

func TestABreachInTheErrorCatalogIsSeen(t *testing.T) {
	root := t.TempDir()
	writeFiles(t, root, map[string]string{
		"pairing/app/service.go":         `package app; var a = problem.New("PAIR_001", 409, "Paired")`,
		"pairing/domain/errors.go":       `package domain; var a = problem.New("SESS_001", 404, "Gone")`,
		"sessions/domain/errors.go":      `package domain; var a, b = problem.New("SESS_001", 404, "Gone"), problem.New("SESS_002", 409, "Closed")`,
		"sessions/domain/errors_test.go": `package domain; var c = problem.New("TEST_001", 400, "Wrong")`,
	})
	// The page speaks of SESS_002, and has no row for it.
	page := "| `PAIR_001` <a id=\"pair_001\" /> | 409 |\n| `SESS_001` <a id=\"sess_001\" /> | not `SESS_002` |"
	want := []string{
		"error code PAIR_001 is made in pairing/app/service.go",
		"error code SESS_001 is registered twice: pairing/domain/errors.go and sessions/domain/errors.go",
		"error code SESS_002 (sessions/domain/errors.go) has no row",
	}
	got := catalogViolations(catalogCodes(t, root), page)
	if !slices.EqualFunc(got, want, strings.HasPrefix) {
		t.Fatalf("saw %q, want %q", got, want)
	}
}

// catalogCodes lists the codes that the Go files under root make, tests left
// out, each with the files that make it.
func catalogCodes(t *testing.T, root string) map[string][]string {
	t.Helper()
	codes := map[string][]string{}
	for _, file := range goFilesUnder(t, root) {
		if strings.HasSuffix(file, "_test.go") {
			continue
		}
		rel, _ := filepath.Rel(root, file)
		for _, match := range catalogEntry.FindAllStringSubmatch(readFile(t, file), -1) {
			codes[match[1]] = append(codes[match[1]], filepath.ToSlash(rel))
		}
	}
	return codes
}

func catalogViolations(codes map[string][]string, page string) []string {
	var violations []string
	for _, code := range slices.Sorted(maps.Keys(codes)) {
		files := codes[code]
		if len(files) > 1 {
			violations = append(violations, "error code "+code+" is registered twice: "+strings.Join(files, " and "))
		}
		// A use case answers with what its domain lists, so whoever adds a
		// failure reads the ones there are.
		for _, file := range files {
			if !isInADomain(file) {
				violations = append(violations, "error code "+code+" is made in "+file+": list it in the domain of its context, as sessions/domain/errors.go does, and return that value")
			}
		}
		// The anchor of its row is where the `type` URI leads.
		row := "`" + code + "` <a id=\"" + strings.ToLower(code) + "\" />"
		if !strings.Contains(page, row) {
			violations = append(violations, "error code "+code+" ("+files[0]+") has no row in docs/docs/errors.md, which starts with | "+row+" |; a `type` URI that resolves to nothing is worse than none")
		}
	}
	return violations
}
