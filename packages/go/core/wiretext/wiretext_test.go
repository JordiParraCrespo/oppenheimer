package wiretext_test

import (
	"strings"
	"testing"
	"unicode/utf16"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/wiretext"
)

// An emoji is two units on the wire: a count in runes or bytes would let a cut
// text past a schema's max, or cut far short of it.
func TestLenCountsUTF16Units(t *testing.T) {
	for _, s := range []string{"", "hola", "😀", "a😀b", "日本語"} {
		if got, want := wiretext.Len(s), len(utf16.Encode([]rune(s))); got != want {
			t.Fatalf("Len(%q) = %d, want %d", s, got, want)
		}
	}
}

// A cut that lands inside an emoji drops it whole rather than splitting it.
func TestFitNeverSplitsACharacter(t *testing.T) {
	if got := wiretext.Fit("a😀b", 2); got != "a" {
		t.Fatalf("Fit = %q, want %q", got, "a")
	}
	if got := wiretext.Fit("a😀b", 3); got != "a😀" {
		t.Fatalf("Fit = %q, want %q", got, "a😀")
	}
	if got := wiretext.Fit("hola", 10); got != "hola" {
		t.Fatalf("Fit = %q", got)
	}
}

// A bound in bytes lands inside most characters that are not ASCII: the cut
// goes back to the start of the one it landed in.
func TestFitBytesNeverSplitsACharacter(t *testing.T) {
	for _, c := range []struct {
		n    int
		want string
	}{{-1, ""}, {0, ""}, {1, "a"}, {2, "a"}, {3, "añ"}, {6, "añ"}, {7, "añ😀"}, {8, "añ😀"}} {
		if got := wiretext.FitBytes("añ😀", c.n); got != c.want {
			t.Errorf("FitBytes(%d) = %q, want %q", c.n, got, c.want)
		}
	}
}

// A cut text, mark included, fits the bound; a short one comes back as it was;
// invalid UTF-8 is replaced so the wire never carries it.
func TestCutFitsTheBoundWithItsMark(t *testing.T) {
	cut := wiretext.Cut(strings.Repeat("😀", 100), 51, " […cut]")
	if wiretext.Len(cut) > 51 || !strings.HasSuffix(cut, " […cut]") {
		t.Fatalf("cut to %d units: %q", wiretext.Len(cut), cut)
	}
	if got := wiretext.Cut("hola", 51, " […cut]"); got != "hola" {
		t.Fatalf("short text changed: %q", got)
	}
	if got := wiretext.Cut("a\xffb", 51, "…"); got != "a�b" {
		t.Fatalf("invalid UTF-8 kept: %q", got)
	}
}
