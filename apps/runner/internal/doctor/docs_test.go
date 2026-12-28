package doctor

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// What breaks this: a code a person looks up and does not find, or one code
// for two problems.
func TestEveryCodeIsOneProblemAndIsDocumented(t *testing.T) {
	source, err := os.ReadFile("problems.go")
	if err != nil {
		t.Fatal(err)
	}
	docs, err := os.ReadFile("../../../docs/docs/errors.md")
	if err != nil {
		t.Fatal(err)
	}
	code := regexp.MustCompile(`DOCTOR_\d+`)
	declared := map[string]bool{}
	for _, found := range code.FindAllString(string(source), -1) {
		if declared[found] {
			t.Errorf("%s is two problems", found)
		}
		declared[found] = true
		if !strings.Contains(string(docs), "| `"+found+"` ") {
			t.Errorf("%s has no row in errors.md", found)
		}
	}
	for _, row := range regexp.MustCompile("(?m)^\\| `(DOCTOR_\\d+)`").FindAllStringSubmatch(string(docs), -1) {
		if !declared[row[1]] {
			t.Errorf("errors.md explains %s, which nothing finds", row[1])
		}
	}
	if len(declared) < 20 {
		t.Fatalf("read %d codes out of problems.go", len(declared))
	}
}
