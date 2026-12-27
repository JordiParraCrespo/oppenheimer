package doctor

import (
	"fmt"
	"strings"
	"time"
)

// Problem is one thing a check can find, and what a person does about it.
type Problem struct {
	Code   string
	Status Status
	Fix    string
}

// The problems. A code is never given to another problem: a script, or a
// person with last month's report, knows it by that.
var (
	CheckBroken = Problem{"DOCTOR_001", Warn, "Run it again; if it stays, send the report file (`oppenheimer-runner doctor --report <file>`)"}

	RunnerDown     = Problem{"DOCTOR_010", Fail, "Start it with `oppenheimer-runner install`, or read the end of runner.err.log in the log folder"}
	RunnerOutdated = Problem{"DOCTOR_011", Warn, "Run `oppenheimer-runner install`, which restarts it on the installed version"}
	NoService      = Problem{"DOCTOR_012", Fail, "Run `oppenheimer-runner install`"}
	ServiceStopped = Problem{"DOCTOR_013", Fail, "Run `oppenheimer-runner install`, which starts it again"}
	StopsAtLogout  = Problem{"DOCTOR_014", Warn, "Run `sudo loginctl enable-linger $USER`"}
	RunnerStuck    = Problem{"DOCTOR_016", Fail, "Write a report first (`oppenheimer-runner doctor --report <file>`), then restart it with `oppenheimer-runner install`"}
	CannotStart    = Problem{"DOCTOR_017", Fail, "Put right what it says, then start it with `oppenheimer-runner install`"}
	Crashed        = Problem{"DOCTOR_015", Warn, "Nothing to do now; send the report file so the bug can be fixed"}

	NotPaired    = Problem{"DOCTOR_020", Fail, "Pair it from the console: Settings → Hosts → Add host"}
	Unpaired     = Problem{"DOCTOR_021", Fail, "Pair it again from the console (Add host), or forget the account with `oppenheimer-runner unpair <account>`, which also deletes its checkouts"}
	BadIdentity  = Problem{"DOCTOR_022", Fail, "Pair this account again from the console (Add host)"}
	LinkDown     = Problem{"DOCTOR_023", Fail, "Check this host's network, and that the address answers from here; the runner keeps trying on its own"}
	LinkUnsteady = Problem{"DOCTOR_024", Warn, "Nothing to do if it comes back within a minute; the runner is connecting again"}

	HostUnfit      = Problem{"DOCTOR_030", Fail, "Run the runner as an ordinary user on macOS, Debian or Ubuntu"}
	ToolMissing    = Problem{"DOCTOR_031", Fail, "Install it with this system's package manager"}
	NoAgent        = Problem{"DOCTOR_032", Warn, "Install one, for example with `oppenheimer-runner agents install claude`"}
	DiskLow        = Problem{"DOCTOR_033", Fail, "Free some space: close sessions you are done with, whose checkouts go with them"}
	WorkFolderShut = Problem{"DOCTOR_034", Fail, "Give this user the right to write there, or choose another with `oppenheimer-runner workspaces --set <folder>`"}

	SavesFail       = Problem{"DOCTOR_040", Fail, "Free some space, and check that this user may write there; until it saves, a restart forgets what changed"}
	HomeShut        = Problem{"DOCTOR_042", Fail, "Give this user the right to read and write there; a disk that is gone, or mounted read-only, has to be mounted again"}
	SessionsDamaged = Problem{"DOCTOR_041", Warn, "Look for a session that is missing from the console; the damaged file is kept beside the others"}

	UpdateFailed     = Problem{"DOCTOR_050", Warn, "Nothing to do if a later one lands; `oppenheimer-runner update` tries again now"}
	UpdateRolledBack = Problem{"DOCTOR_051", Warn, "Nothing to do: the version before it runs, and the next release is tried on its own"}
)

// finding is the problem as check met it.
func (p Problem) finding(check, format string, args ...any) Finding {
	return Finding{Check: check, Status: p.Status, Code: p.Code, Says: fmt.Sprintf(format, args...), Fix: p.Fix}
}

// at is f with when it began.
func (f Finding) at(since time.Time) Finding {
	if !since.IsZero() {
		since = since.UTC()
		f.Since = &since
	}
	return f
}

func firstLines(text string, n int) string {
	lines := strings.SplitN(text, "\n", n+1)
	return strings.Join(lines[:min(n, len(lines))], "\n")
}
