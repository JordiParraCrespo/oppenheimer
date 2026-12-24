package git

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// FuzzDiffListings holds the two `-z` listings to what git means by them: a
// changed file and a renamed one, whatever their names hold (a tab, a
// newline, digits that look like a count), come back with those names, and
// their counts land on them. The regression is a name read as part of the
// record's own field, which moves every file after it by one.
func FuzzDiffListings(f *testing.F) {
	f.Add("a.go", "old name.go", "new\tname.go")
	f.Add("1\t2\tx", "R100", "-\t-\t")
	f.Add("line\nbreak", "ñ", "\xff")
	f.Fuzz(func(t *testing.T, changed, from, to string) {
		for _, path := range []string{changed, from, to} {
			if path == "" || strings.Contains(path, "\x00") {
				t.Skip("not a path git can hold")
			}
		}
		if changed == to {
			t.Skip("one path is listed once")
		}
		files := parseNameStatus(fmt.Sprintf("M\x00%s\x00R087\x00%s\x00%s\x00", changed, from, to))
		counts := parseNumstat(fmt.Sprintf("3\t4\t%s\x005\t6\t\x00%s\x00%s\x00", changed, from, to))
		got := joinCounts(files, counts)
		want := []domain.ChangedFile{
			{Status: domain.ChangeModified, Path: changed, Additions: 3, Deletions: 4},
			{Status: domain.ChangeRenamed, Path: to, OldPath: from, Additions: 5, Deletions: 6},
		}
		if !slices.Equal(got, want) {
			t.Fatalf("read %+v, want %+v", got, want)
		}
	})
}

// FuzzGitOutput feeds the parsers what no git would write, cut short or
// garbled: they skip it, and never panic, which would end the whole runner.
func FuzzGitOutput(f *testing.F) {
	f.Add("1\t2\tfile\x00-\t-\t\x00old\x00new\x00")
	f.Add("R100\x00old")
	f.Add("worktree /a\nHEAD 1\nbranch refs/heads/x\nlocked why\n\nworktree /b\ndetached\n")
	f.Fuzz(func(t *testing.T, out string) {
		parseNameStatus(out)
		parseNumstat(out)
		for _, record := range parseWorktreeList(out) {
			if record.path == "" {
				t.Fatalf("a worktree with no path from %q", out)
			}
		}
	})
}
