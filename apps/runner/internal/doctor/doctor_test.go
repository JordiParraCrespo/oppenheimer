package doctor

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"syscall"
	"testing"
	"testing/synctest"
	"time"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
	svcdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/domain"
	upddomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/atomicfile"
)

// What breaks this: a check that hangs on the very thing that is wrong (a dead
// mount, a service manager that does not answer) taking the report with it.
func TestAReportComesWhateverOneCheckDoes(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		stuck := make(chan struct{})
		report := Examine(t.Context(), "1.2.3", true, []Check{
			{"stuck", func(context.Context) []Finding { <-stuck; return nil }},
			{"broken", func(context.Context) []Finding { panic("nil map") }},
			{"well", func(context.Context) []Finding { return []Finding{fine("well", "yes")} }},
		})
		close(stuck)
		var got []string
		for _, finding := range report.Findings {
			got = append(got, finding.Check+" "+finding.Code)
		}
		if want := []string{"stuck DOCTOR_001", "broken DOCTOR_001", "well "}; !reflect.DeepEqual(got, want) {
			t.Fatalf("found %q, want %q", got, want)
		}
		if report.Worst() != Warn {
			t.Fatalf("worst = %s", report.Worst())
		}
	})
}

func codes(findings []Finding) string {
	var all []string
	for _, finding := range findings {
		if finding.Status != OK {
			all = append(all, finding.Code)
		}
	}
	return strings.Join(all, " ")
}

func ready() hostdomain.Facts {
	return hostdomain.Facts{
		Platform: hostdomain.PlatformDebian, DiskFreeBytes: 50 << 30, DiskTotalBytes: 100 << 30,
		Tools: []hostdomain.Tool{
			{Name: hostdomain.ToolGit, Version: "2.43", Path: "/usr/bin/git", Required: true},
			{Name: hostdomain.ToolTmux, Version: "3.4", Path: "/usr/bin/tmux", Required: true},
			{Name: hostdomain.ToolClaude, Version: "2", Path: "/usr/bin/claude"},
		},
	}
}

// What breaks this: a host that opens no session and a doctor that says it is
// well, or a well host told that something is wrong.
func TestWhatIsWrongWithAMachineIsNamed(t *testing.T) {
	for name, c := range map[string]struct {
		change func(*hostdomain.Facts)
		want   string
	}{
		"nothing":       {func(*hostdomain.Facts) {}, ""},
		"root":          {func(f *hostdomain.Facts) { f.Root = true }, HostUnfit.Code},
		"no tmux":       {func(f *hostdomain.Facts) { f.Tools[1].Path, f.Tools[1].Version = "", "" }, ToolMissing.Code},
		"no agent":      {func(f *hostdomain.Facts) { f.Tools = f.Tools[:2] }, NoAgent.Code},
		"a full disk":   {func(f *hostdomain.Facts) { f.DiskFreeBytes = 1 << 30 }, DiskLow.Code},
		"no byte left":  {func(f *hostdomain.Facts) { f.DiskFreeBytes = 0 }, DiskLow.Code},
		"a disk unread": {func(f *hostdomain.Facts) { f.DiskFreeBytes, f.DiskTotalBytes = 0, 0 }, ""},
	} {
		t.Run(name, func(t *testing.T) {
			facts := ready()
			c.change(&facts)
			if got := codes(machine(facts)); got != c.want {
				t.Fatalf("found %q, want %q", got, c.want)
			}
		})
	}
}

func TestWhatIsWrongWithTheServiceIsNamed(t *testing.T) {
	for want, status := range map[string]svcdomain.Status{
		"":                  {Installed: true, Running: true},
		NoService.Code:      {},
		ServiceStopped.Code: {Installed: true, StopsAtLogout: true},
		StopsAtLogout.Code:  {Installed: true, Running: true, StopsAtLogout: true},
	} {
		if got := codes(service(status)); got != want {
			t.Errorf("%+v: found %q, want %q", status, got, want)
		}
	}
}

// What breaks this: every restart of the control plane shown as a broken host,
// or a link down since last night shown as one that is just connecting.
func TestALinkIsAFaultOnceItHasBeenDownAMinute(t *testing.T) {
	now := time.Now()
	for want, link := range map[string]Link{
		"":                {Up: true, Since: now.Add(-time.Hour)},
		LinkUnsteady.Code: {Since: now.Add(-10 * time.Second), Error: "dial refused: HTTP 502"},
		LinkDown.Code:     {Since: now.Add(-time.Hour), Error: "dial refused: HTTP 502"},
	} {
		if got := codes(links([]Link{link}, now)); got != want {
			t.Errorf("%+v: found %q, want %q", link, got, want)
		}
	}
}

func TestWhatHappenedToTheLastUpdateIsNamed(t *testing.T) {
	for want, phase := range map[string]upddomain.Phase{
		UpdateFailed.Code: upddomain.PhaseFailed, UpdateRolledBack.Code: upddomain.PhaseRolled, "": upddomain.PhaseHealthy,
	} {
		if got := update(upddomain.State{Phase: phase, From: "1.0.0", To: "1.1.0"}).Code; got != want {
			t.Errorf("%s: found %q, want %q", phase, got, want)
		}
	}
	byHand := upddomain.State{Phase: upddomain.PhaseRolled, From: "1.0.0", To: "1.1.0", Error: upddomain.RolledBackByHand}
	if got := update(byHand); got.Status != OK {
		t.Errorf("a version put back by hand is a fault: %+v", got)
	}
}

func TestSavesThatFailAreNamedSinceTheyBegan(t *testing.T) {
	began := time.Now().Add(-time.Hour)
	runner := Runner{Saves: func() (time.Time, error) { return began, errors.New("no space left on device") }}
	if got := runner.saving(); got.Code != SavesFail.Code || got.Since == nil || !got.Since.Equal(began) {
		t.Fatalf("found %+v", got)
	}
}

// What breaks this: a crash or a damaged file from months ago reported for ever.
func TestWhatHappenedOnceIsToldForAWeek(t *testing.T) {
	log, home := t.TempDir(), t.TempDir()
	host := Host{Paths: layout.Paths{Home: home}}
	state := host.Paths.State()
	now := time.Now()
	for path, body := range map[string]string{
		filepath.Join(log, "crash-"+now.UTC().Format("20060102T150405Z")+".txt"): "panic: bug\n",
		filepath.Join(state, "sessions", "s-1.json"):                             "{",
	} {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	// A session nobody touched for a month, found damaged today.
	session, old := filepath.Join(state, "sessions", "s-1.json"), now.Add(-30*24*time.Hour)
	if err := os.Chtimes(session, old, old); err != nil {
		t.Fatal(err)
	}
	if _, err := atomicfile.SetAside(session); err != nil {
		t.Fatal(err)
	}
	if a, b := crashes(log, now), host.damagedSessions(now); a.Code != Crashed.Code || b.Code != SessionsDamaged.Code {
		t.Fatalf("found %+v and %+v", a, b)
	}
	// Another account on the machine is told neither its name nor that it is.
	asked := host
	asked.Account, asked.Elsewhere = "acct_b", func(id string) bool { return id == "s-1" }
	if got := asked.damagedSessions(now); got.Status != OK {
		t.Fatalf("another account's session was told: %+v", got)
	}
	asked.Elsewhere = func(string) bool { return false }
	if got := asked.damagedSessions(now); got.Code != SessionsDamaged.Code || strings.Contains(got.Says, "s-1") {
		t.Fatalf("a session of nobody known was told as %+v", got)
	}
	later := now.Add(8 * 24 * time.Hour)
	if a, b := crashes(log, later), host.damagedSessions(later); a.Status != OK || b.Status != OK {
		t.Fatalf("a week later found %+v and %+v", a, b)
	}
}

func TestAWorkFolderIsTriedAndLeftAsItWas(t *testing.T) {
	dir := t.TempDir()
	if got := workFolder(dir); got.Status != OK {
		t.Fatalf("found %+v", got)
	}
	if left, _ := os.ReadDir(dir); len(left) != 0 {
		t.Fatalf("left %v behind", left)
	}
	missing := filepath.Join(dir, "not", "yet")
	if got := workFolder(missing); got.Status != OK {
		t.Fatalf("found %+v", got)
	}
	if left, _ := os.ReadDir(dir); len(left) != 0 {
		t.Fatalf("left %v behind", left)
	}
	// Nobody makes a folder in /proc, root included.
	if runtime.GOOS == "linux" {
		if got := workFolder("/proc/not/yet"); got.Code != WorkFolderShut.Code {
			t.Fatalf("a folder that cannot be made was found %+v", got)
		}
	}
	// A file where the folder should be, which even root cannot write into.
	file := filepath.Join(dir, "file")
	if err := os.WriteFile(file, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if got := workFolder(file); got.Code != WorkFolderShut.Code {
		t.Fatalf("found %+v", got)
	}
}

// What breaks this: a full disk explained as a folder of someone else's, and a
// person changing its owner.
func TestAFullDiskIsNamedWhicheverFolderMeetsIt(t *testing.T) {
	full := &os.PathError{Op: "write", Path: "/x", Err: syscall.ENOSPC}
	if got := WorkFolderShut.shut("work folder", "it", full); got.Code != DiskLow.Code || got.Check != "work folder" {
		t.Fatalf("found %+v", got)
	}
	if got := WorkFolderShut.shut("work folder", "it", os.ErrPermission); got.Code != WorkFolderShut.Code {
		t.Fatalf("found %+v", got)
	}
}
