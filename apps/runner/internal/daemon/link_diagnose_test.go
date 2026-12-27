package daemon

import (
	"strings"
	"testing"
	"unicode/utf16"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// What breaks this: the control plane refusing a whole diagnosis for one long
// error in it, which is when it is needed.
func TestASentenceOfAFindingFitsTheWire(t *testing.T) {
	for _, text := range []string{"short", strings.Repeat("x", 5000), strings.Repeat("🌕", 5000), strings.Repeat("é", 1500)} {
		got := sentence(text)
		if n := len(utf16.Encode([]rune(got))); n > link.HostFindingMaxText {
			t.Errorf("%d UTF-16 units, over the %d taken", n, link.HostFindingMaxText)
		}
		if !strings.HasPrefix(text, got) || strings.ContainsRune(got, '\uFFFD') {
			t.Errorf("a character of %.10q was cut in two", text)
		}
	}
}
