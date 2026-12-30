package linkhandler

import (
	"strings"
	"testing"
	"unicode/utf16"
)

// What breaks this: a job's command full of emoji, cut by runes, is longer
// than the control plane's schema counts (UTF-16 units), so its end is
// refused there and the bot is never woken.
func TestAJobsCommandIsCutToWhatTheControlPlaneCounts(t *testing.T) {
	long := strings.Repeat("🚀", 700)
	got := commandLine([]string{"echo", long})
	if n := len(utf16.Encode([]rune(got))); n > 1_000 {
		t.Fatalf("command is %d UTF-16 units, over 1000", n)
	}
	if !strings.HasSuffix(got, "…") || !strings.HasPrefix(got, "echo 🚀") {
		t.Errorf("command = %.40q…", got)
	}
	if short := commandLine([]string{"make", "report"}); short != "make report" {
		t.Errorf("short command = %q", short)
	}
}
