package command

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// What breaks this: a person told to type a command that answers with its
// usage.
func TestEveryCommandTheDoctorNamesIsTakenAsPrinted(t *testing.T) {
	source, err := os.ReadFile("../doctor/problems.go")
	if err != nil {
		t.Fatal(err)
	}
	named := regexp.MustCompile("`oppenheimer-runner ([^`]+)`").FindAllStringSubmatch(string(source), -1)
	if len(named) < 5 {
		t.Fatalf("read %d commands out of problems.go", len(named))
	}
	for _, match := range named {
		at, words := (invocation{root(), "runner"}), strings.Fields(match[1])
		for len(words) > 0 && len(at.Subcommands) > 0 {
			next, ok := at.find(words[0])
			if !ok {
				break
			}
			at, words = next, words[1:]
		}
		if len(at.Subcommands) > 0 {
			t.Errorf("%q is no command", match[0])
			continue
		}
		args, err := at.parse(at.flagSet(), words)
		if err != nil || len(args) < at.Args.min || !at.Args.unbounded && len(args) > at.Args.max {
			t.Errorf("%s is refused: arguments %q, %v", match[0], args, err)
		}
	}
}
