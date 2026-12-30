package tmux_test

import (
	"context"
	"io"
	"os/exec"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/tmux"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// server returns a tmux server on a socket unique to this test, and kills it
// afterwards.
//
// It skips unless tmux can actually start a server. Checking PATH is not
// enough: a container without a usable pty layer has the binary and cannot
// fork a server, and that is the environment's problem rather than this
// package's. A CI runner with tmux installed runs every test here.
func server(t *testing.T) *tmux.Server {
	t.Helper()
	if _, err := exec.LookPath("tmux"); err != nil {
		t.Skip("tmux is not installed")
	}
	// Probe on a socket of its own: `-f` is read when a server starts, so
	// starting one here would leave the test talking to a server that never
	// read the config the runner passes.
	probe := "opp-probe-" + strings.ReplaceAll(t.Name(), "/", "-")
	if out, err := exec.Command("tmux", "-L", probe, "start-server").CombinedOutput(); err != nil {
		t.Skipf("tmux cannot start a server here (%s): %v", strings.TrimSpace(string(out)), err)
	}
	_ = exec.Command("tmux", "-L", probe, "kill-server").Run() //nolint:errcheck // best effort
	socket := "opp-test-" + strings.ReplaceAll(t.Name(), "/", "-")
	t.Cleanup(func() {
		_ = exec.Command("tmux", "-L", socket, "kill-server").Run() //nolint:errcheck // best effort
	})
	s, err := tmux.New(tmux.Options{Socket: socket, ConfigPath: t.TempDir() + "/tmux.conf"})
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestCreateListAndKillASession(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	if err := s.Available(ctx); err != nil {
		t.Fatal(err)
	}

	if err := s.Create(ctx, "opp-abc", t.TempDir(), "", nil); err != nil {
		t.Fatalf("create: %v", err)
	}

	names, err := s.List(ctx)
	if err != nil || len(names) != 1 || names[0] != "opp-abc" {
		t.Fatalf("list = %v, err = %v", names, err)
	}
	if has, err := s.Has(ctx, "opp-abc"); err != nil || !has {
		t.Fatalf("has = %v, err = %v", has, err)
	}

	if err := s.Kill(ctx, "opp-abc"); err != nil {
		t.Fatalf("kill: %v", err)
	}
	if has, _ := s.Has(ctx, "opp-abc"); has {
		t.Fatal("the session is still there after kill")
	}
}

func TestListOnAHostWithNoServerIsEmptyNotAnError(t *testing.T) {
	s := server(t)

	names, err := s.List(context.Background())

	if err != nil {
		t.Fatalf("a host that has never opened a session is not an error: %v", err)
	}
	if len(names) != 0 {
		t.Fatalf("names = %v", names)
	}
}

func TestKillingASessionThatIsAlreadyGoneSucceeds(t *testing.T) {
	if err := server(t).Kill(context.Background(), "opp-never-existed"); err != nil {
		t.Fatalf("kill: %v", err)
	}
}

func TestWindowsAreTheSessionsTabs(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	dir := t.TempDir()
	if err := s.Create(ctx, "opp-tabs", dir, "", nil); err != nil {
		t.Fatal(err)
	}

	index, err := s.NewWindow(ctx, "opp-tabs", dir, "")
	if err != nil {
		t.Fatalf("new-window: %v", err)
	}
	if index == 0 {
		t.Fatal("a new tab must not be window 0, which is the agent's")
	}

	windows, err := s.Windows(ctx, "opp-tabs")
	if err != nil || len(windows) != 2 {
		t.Fatalf("windows = %v, err = %v", windows, err)
	}
	if !windows[0].Agent || windows[1].Agent {
		t.Fatalf("window 0 is the agent's: %+v", windows)
	}

	if err := s.KillWindow(ctx, "opp-tabs:"+itoa(index)); err != nil {
		t.Fatalf("kill-window: %v", err)
	}
	windows, _ = s.Windows(ctx, "opp-tabs")
	if len(windows) != 1 {
		t.Fatalf("windows after closing a tab = %v", windows)
	}
}

// A session killed by hand while its shell is watched leaves the view behind,
// and a terminal that asks whether its window still runs must hear no.
func TestAViewIsNotTakenForTheSessionItOutlived(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	if err := s.Create(ctx, "opp-gone~view~1", t.TempDir(), "", nil); err != nil {
		t.Fatal(err)
	}
	if windows, err := s.Windows(ctx, "opp-gone"); err == nil {
		t.Fatalf("a session that is gone has windows: %+v", windows)
	}
	if exists, err := s.Has(ctx, "opp-gone"); err != nil || exists {
		t.Fatalf("a session that is gone exists = %v, err = %v", exists, err)
	}
	if index, err := s.NewWindow(ctx, "opp-gone", t.TempDir(), ""); err == nil {
		t.Fatalf("a tab opened in a session that is gone, as window %d", index)
	}
}

func TestTheEnvironmentIsInheritedByEveryWindow(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	dir := t.TempDir()
	env := map[string]string{"OPPENHEIMER_SESSION": "abc123"}
	if err := s.Create(ctx, "opp-env", dir, "", env); err != nil {
		t.Fatal(err)
	}
	index, err := s.NewWindow(ctx, "opp-env", dir, "")
	if err != nil {
		t.Fatal(err)
	}

	if err := s.SendKeys(ctx, "opp-env:"+itoa(index), "printf '[%s]' \"$OPPENHEIMER_SESSION\"\n"); err != nil {
		t.Fatal(err)
	}
	screen := waitFor(t, s, "opp-env:"+itoa(index), "[abc123]")
	if !strings.Contains(screen, "[abc123]") {
		t.Fatalf("a later tab did not inherit the session environment:\n%s", screen)
	}
}

func TestCaptureReadsWhatTheAgentPrinted(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	if err := s.Create(ctx, "opp-capture", t.TempDir(), "", nil); err != nil {
		t.Fatal(err)
	}

	if err := s.SendKeys(ctx, "opp-capture:0", "echo hello-from-the-pane\n"); err != nil {
		t.Fatal(err)
	}

	if screen := waitFor(t, s, "opp-capture:0", "hello-from-the-pane"); !strings.Contains(screen, "hello-from-the-pane") {
		t.Fatalf("capture:\n%s", screen)
	}
}

// A watcher's scrollback reaches past the screen and keeps its colours, so
// it reads as the terminal drew it.
func TestScrollbackKeepsTheLinesAboveTheScreenWithTheirColours(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	if err := s.Create(ctx, "opp-scrollback", t.TempDir(), "", nil); err != nil {
		t.Fatal(err)
	}
	if err := s.SendKeys(ctx, "opp-scrollback:0", "for i in $(seq 1 80); do printf '\\033[32mgreen-%d\\033[0m\\n' $i; done\n"); err != nil {
		t.Fatal(err)
	}
	waitFor(t, s, "opp-scrollback:0", "green-80")

	page, err := s.CaptureHistory(ctx, "opp-scrollback:0", 200, true)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(page, "green-1\x1b") && !strings.Contains(page, "\x1b[32mgreen-1") {
		t.Fatalf("the first line, scrolled off the screen, is missing or lost its colour:\n%q", page)
	}
}

// Text that starts with a dash is typed, not read as a tmux flag: without
// `--`, "-R" reset the terminal and "--force" failed with nothing typed.
func TestTextStartingWithADashIsTyped(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	if err := s.Create(ctx, "opp-dash", t.TempDir(), "", nil); err != nil {
		t.Fatal(err)
	}
	for _, text := range []string{"-R", "--force", "--"} {
		if err := s.SendKeys(ctx, "opp-dash:0", text); err != nil {
			t.Fatalf("%q: %v", text, err)
		}
	}
	if screen := waitFor(t, s, "opp-dash:0", "-R--force--"); !strings.Contains(screen, "-R--force--") {
		t.Fatalf("capture:\n%s", screen)
	}
}

func TestAttachStreamsAndDetachingLeavesTheSessionRunning(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	if err := s.Create(ctx, "opp-attach", t.TempDir(), "", nil); err != nil {
		t.Fatal(err)
	}

	attachment, err := s.Attach(ctx, "opp-attach:0", app.Size{Cols: 80, Rows: 24}, false)
	if err != nil {
		t.Fatalf("attach: %v", err)
	}
	if _, err := io.WriteString(attachment, "echo streamed-through-the-pty\n"); err != nil {
		t.Fatal(err)
	}
	if !readUntil(t, attachment, "streamed-through-the-pty") {
		t.Fatal("nothing came back through the PTY")
	}
	if err := attachment.Resize(app.Size{Cols: 100, Rows: 30}); err != nil {
		t.Fatalf("resize: %v", err)
	}

	// Closing a tab detaches; it does not end the session.
	if err := attachment.Close(); err != nil {
		t.Fatalf("close: %v", err)
	}
	if has, err := s.Has(ctx, "opp-attach"); err != nil || !has {
		t.Fatal("detaching must leave the session running — that is the whole product")
	}
}

// A link a program prints (Claude Code's `[24093](https://…)` is an OSC 8
// hyperlink) reaches the browser with its URL. tmux keeps hyperlinks only for
// a client whose terminal declares them; without that the reader sees the
// link's text and nothing to click.
func TestAHyperlinkReachesTheBrowserWithItsURL(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	if err := s.Create(ctx, "opp-link", t.TempDir(), "", nil); err != nil {
		t.Fatal(err)
	}
	attachment, err := s.Attach(ctx, "opp-link:0", app.Size{Cols: 80, Rows: 24}, false)
	if err != nil {
		t.Fatalf("attach: %v", err)
	}
	t.Cleanup(func() { _ = attachment.Close() })

	// The URL is whole only in the command's output, never in what was typed.
	if _, err := io.WriteString(attachment, `printf '\033]8;;https://%s/order\033\\order\033]8;;\033\\\n' example.com`+"\n"); err != nil {
		t.Fatal(err)
	}
	if !readUntil(t, attachment, ";https://example.com/order\x1b\\") {
		t.Fatal("the hyperlink's URL never came through the PTY")
	}
}

// Redraw is what repairs a screen whose bytes were lost on the way (the
// direct path closing mid-stream): the client paints everything again, and
// what was already on the screen comes through the PTY a second time — and
// only because it was asked, once the screen had gone quiet.
func TestRedrawPaintsTheWholeScreenAgain(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	if err := s.Create(ctx, "opp-redraw", t.TempDir(), "", nil); err != nil {
		t.Fatal(err)
	}
	attachment, err := s.Attach(ctx, "opp-redraw:0", app.Size{Cols: 80, Rows: 24}, false)
	if err != nil {
		t.Fatalf("attach: %v", err)
	}
	t.Cleanup(func() { _ = attachment.Close() })

	var mu sync.Mutex
	var seen strings.Builder
	go func() {
		buf := make([]byte, 4096)
		for {
			n, err := attachment.Read(buf)
			mu.Lock()
			seen.Write(buf[:n])
			mu.Unlock()
			if err != nil {
				return
			}
		}
	}()
	marks := func() int {
		mu.Lock()
		defer mu.Unlock()
		return strings.Count(seen.String(), "on-the-screen")
	}
	// How many times the marker has come through, once nothing new arrives.
	// It first gives one more than `past` up to `patience` to come: a busy
	// machine can be quiet for longer than the pause below before the shell
	// or the redraw starts.
	settledPast := func(past int, patience time.Duration) int {
		for deadline := time.Now().Add(patience); marks() <= past && time.Now().Before(deadline); {
			time.Sleep(20 * time.Millisecond)
		}
		last, quietSince := -1, time.Now()
		for time.Since(quietSince) < 500*time.Millisecond {
			mu.Lock()
			now := seen.Len()
			mu.Unlock()
			if now != last {
				last, quietSince = now, time.Now()
			}
			time.Sleep(20 * time.Millisecond)
		}
		return marks()
	}

	// The marker appears only in the command's output, never in what was typed.
	if _, err := io.WriteString(attachment, "printf 'on-%s-screen\\n' the\n"); err != nil {
		t.Fatal(err)
	}
	before := settledPast(0, 5*time.Second)
	if before == 0 {
		t.Fatal("the command's output never came through the PTY")
	}
	if err := attachment.Redraw(); err != nil {
		t.Fatalf("redraw: %v", err)
	}
	// Short of the 5 s after which tmux paints again by itself, for a terminal
	// that never answered what it asked on attach, as this one never does.
	if after := settledPast(before, 2*time.Second); after <= before {
		t.Fatalf("a redraw did not paint the screen again (marker seen %d times, then %d)", before, after)
	}
}

func TestPanesListsEverySessionWithItsTitleInOneCall(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	// A program that never touches the title, as a shell prompt might.
	for _, name := range []string{"opp-abc", "opp-def"} {
		if err := s.Create(ctx, name, t.TempDir(), "sleep 60", nil); err != nil {
			t.Fatalf("create %s: %v", name, err)
		}
	}
	socket := "opp-test-" + strings.ReplaceAll(t.Name(), "/", "-")
	if out, err := exec.Command("tmux", "-L", socket, "select-pane", "-t", "opp-abc:0", "-T", "my  title with spaces").CombinedOutput(); err != nil {
		t.Fatalf("set the title: %s: %v", out, err)
	}

	panes, err := s.Panes(ctx)
	if err != nil {
		t.Fatal(err)
	}

	byName := map[string]app.Pane{}
	for _, pane := range panes {
		byName[pane.Session] = pane
	}
	if len(panes) != 2 || len(byName) != 2 {
		t.Fatalf("panes = %+v, want one per session", panes)
	}
	if abc := byName["opp-abc"]; abc.Window != 0 || !abc.Active || abc.Title != "my  title with spaces" {
		t.Fatalf("opp-abc = %+v, want window 0, active, with its title whole", abc)
	}
}

func TestPanesOnAHostWithNoServerIsEmptyNotAnError(t *testing.T) {
	s := server(t)

	panes, err := s.Panes(context.Background())

	if err != nil || len(panes) != 0 {
		t.Fatalf("panes = %v, err = %v, want none and no error", panes, err)
	}
}

// waitFor polls capture-pane until the text shows up or the deadline passes.
func waitFor(t *testing.T, s *tmux.Server, target, want string) string {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	var screen string
	for time.Now().Before(deadline) {
		captured, err := s.Capture(context.Background(), target)
		if err == nil {
			screen = captured.Body
			if strings.Contains(screen, want) {
				return screen
			}
		}
		time.Sleep(50 * time.Millisecond)
	}
	return screen
}

func readUntil(t *testing.T, r io.Reader, want string) bool {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	var seen strings.Builder
	buf := make([]byte, 4096)
	for time.Now().Before(deadline) {
		n, err := r.Read(buf)
		if n > 0 {
			seen.Write(buf[:n])
			if strings.Contains(seen.String(), want) {
				return true
			}
		}
		if err != nil {
			return false
		}
	}
	return false
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var digits []byte
	for n > 0 {
		digits = append([]byte{byte('0' + n%10)}, digits...)
		n /= 10
	}
	return string(digits)
}

func TestPasteIsABracketedPasteForAProgramThatAskedForOne(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	// A program that turns bracketed paste on, as every agent's prompt does,
	// and shows its raw input: the markers around the text are what tells
	// an agent a path was pasted rather than typed.
	program := `sh -c 'stty raw -echo; printf "\033[?2004hready "; exec cat -v'`
	if err := s.Create(ctx, "opp-paste", t.TempDir(), program, nil); err != nil {
		t.Fatal(err)
	}
	// Pasting before the program has asked for brackets would paste bare.
	waitFor(t, s, "opp-paste:0", "ready")

	if err := s.Paste(ctx, "opp-paste:0", "0b6f3f7e-5a3c-4c8e-9a4f-2f1d8c9b7a61", "/tmp/shot.png"); err != nil {
		t.Fatal(err)
	}

	want := "^[[200~/tmp/shot.png^[[201~"
	if screen := waitFor(t, s, "opp-paste:0", want); !strings.Contains(screen, want) {
		t.Fatalf("capture:\n%s", screen)
	}
}

func TestASessionLaunchesWiderThanTmuxsDefault(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	if err := s.Create(ctx, "opp-launch-size", t.TempDir(), "", nil); err != nil {
		t.Fatalf("create: %v", err)
	}

	out, err := exec.Command("tmux", "-L", "opp-test-"+t.Name(),
		"display-message", "-p", "-t", "opp-launch-size", "#{window_width}x#{window_height}").Output()
	if err != nil {
		t.Fatalf("display-message: %v", err)
	}

	if got := strings.TrimSpace(string(out)); got != "132x40" {
		t.Fatalf("a detached session launched at %s, want 132x40 (tmux's own default is 80x24)", got)
	}
}

func TestLaunchReplacesTheShellWithTheProgramInPlace(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	worktree := t.TempDir()
	if err := s.Create(ctx, "opp-launch", t.TempDir(), "", map[string]string{"OPPENHEIMER_SESSION": "launched-session"}); err != nil {
		t.Fatal(err)
	}
	if err := s.SendKeys(ctx, "opp-launch:0", "echo typed-before-the-launch\n"); err != nil {
		t.Fatal(err)
	}
	waitFor(t, s, "opp-launch:0", "typed-before-the-launch")

	// The program is the pane's own process, started in dir with the
	// session's environment, and what the shell held is gone with it.
	if err := s.Launch(ctx, "opp-launch:0", worktree, `sh -c 'pwd; echo "agent-for-$OPPENHEIMER_SESSION"; sleep 30'`); err != nil {
		t.Fatal(err)
	}
	screen := waitFor(t, s, "opp-launch:0", "agent-for-launched-session")
	if !strings.Contains(screen, worktree) {
		t.Fatalf("the program did not start in the worktree:\n%s", screen)
	}
	// Scrollback too: a reader who scrolls up finds the program's first
	// line, not the shell it replaced.
	socket := "opp-test-" + strings.ReplaceAll(t.Name(), "/", "-")
	history, err := exec.Command("tmux", "-L", socket, "capture-pane", "-p", "-S", "-", "-t", "opp-launch:0").Output()
	if err != nil {
		t.Fatal(err)
	}
	if all := screen + string(history); strings.Contains(all, "typed-before-the-launch") || strings.Contains(all, "sleep 30") {
		t.Fatalf("the pane still holds what came before the program, or how it was started:\n%s", all)
	}
}

// Watching a shell window must not move or resize anyone watching the
// agent's. tmux keeps one current window per session, so attaching a second
// client to `name:1` switched the first client, the agent's terminal, to the
// shell too; and a view grouped with the session shrank the agent's window to
// the side pane's size. A view keeps each client on its own window, and leaves no session the
// runner would list or count as an orphan; killing the session ends it.
func TestWatchingAShellLeavesTheAgentsTerminalOnTheAgent(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	if err := s.Create(ctx, "opp-view", t.TempDir(), "", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := s.NewWindow(ctx, "opp-view", t.TempDir(), ""); err != nil {
		t.Fatal(err)
	}
	agent, err := s.Attach(ctx, "opp-view:0", app.Size{Cols: 120, Rows: 40}, false)
	if err != nil {
		t.Fatal(err)
	}
	defer agent.Close()
	go io.Copy(io.Discard, agent) //nolint:errcheck // drains the client
	shell, err := s.Attach(ctx, "opp-view:1", app.Size{Cols: 50, Rows: 20}, false)
	if err != nil {
		t.Fatal(err)
	}
	go io.Copy(io.Discard, shell) //nolint:errcheck // drains the client

	clients := func() string {
		out, _ := exec.Command("tmux", "-L", "opp-test-"+t.Name(), "list-clients", "-F", "#{session_name}:#{window_index}").Output()
		return strings.TrimSpace(string(out))
	}
	deadline := time.Now().Add(5 * time.Second)
	for strings.Count(clients(), "\n") < 1 && time.Now().Before(deadline) {
		time.Sleep(50 * time.Millisecond)
	}
	got := clients()
	if !strings.Contains(got, "opp-view:0") || !strings.Contains(got, "~view~") {
		t.Fatalf("clients = %q, want the agent's on opp-view:0 and the shell's on a view", got)
	}
	for line := range strings.SplitSeq(got, "\n") {
		if strings.HasPrefix(line, "opp-view:") && line != "opp-view:0" {
			t.Fatalf("the agent's client moved to %q", line)
		}
	}
	// The side pane's small client sizes the shell's window, never the agent's,
	// even once the console resizes it after attaching.
	if err := shell.Resize(app.Size{Cols: 48, Rows: 18}); err != nil {
		t.Fatal(err)
	}
	time.Sleep(300 * time.Millisecond)
	size, _ := exec.Command("tmux", "-L", "opp-test-"+t.Name(), "display-message", "-p", "-t", "opp-view:0", "#{window_width}x#{window_height}").Output()
	if got := strings.TrimSpace(string(size)); got != "120x40" {
		t.Fatalf("the agent's window is %s with a small shell client beside it, want 120x40", got)
	}
	if names, _ := s.List(ctx); len(names) != 1 || names[0] != "opp-view" {
		t.Fatalf("list = %v, want the session alone", names)
	}

	if err := s.Kill(ctx, "opp-view"); err != nil {
		t.Fatal(err)
	}
	out, _ := exec.Command("tmux", "-L", "opp-test-"+t.Name(), "list-sessions").CombinedOutput()
	if strings.Contains(string(out), "opp-view") {
		t.Fatalf("sessions left after kill: %s", out)
	}
	_ = shell.Close()
}

// Opening a shell must not take the agent's terminal with it: without -d,
// tmux made the new window the session's current one, and the agent's
// client showed the shell while the side pane's tab was open.
func TestOpeningAShellLeavesTheAgentsTerminalOnTheAgent(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	if err := s.Create(ctx, "opp-bg", t.TempDir(), "", nil); err != nil {
		t.Fatal(err)
	}
	agent, err := s.Attach(ctx, "opp-bg:0", app.Size{Cols: 80, Rows: 24}, false)
	if err != nil {
		t.Fatal(err)
	}
	defer agent.Close()
	go io.Copy(io.Discard, agent) //nolint:errcheck // drains the client
	current := func() string {
		out, _ := exec.Command("tmux", "-L", "opp-test-"+t.Name(), "list-clients", "-F", "#{window_index}").Output()
		return strings.TrimSpace(string(out))
	}
	deadline := time.Now().Add(5 * time.Second)
	for current() == "" && time.Now().Before(deadline) {
		time.Sleep(50 * time.Millisecond)
	}

	if _, err := s.NewWindow(ctx, "opp-bg", t.TempDir(), ""); err != nil {
		t.Fatal(err)
	}
	if got := current(); got != "0" {
		t.Fatalf("the agent's client is on window %q after a shell opened, want 0", got)
	}
}

// A window opened with a title keeps it once a program runs in it: tmux
// renames a window it named itself after the program, and the tab would
// then say `node` where the agent it holds is codex.
func TestATitledWindowKeepsItsNameWhileAProgramRuns(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	dir := t.TempDir()
	if err := s.Create(ctx, "opp-titled", dir, "", nil); err != nil {
		t.Fatal(err)
	}
	index, err := s.NewWindow(ctx, "opp-titled", dir, "codex")
	if err != nil {
		t.Fatalf("new-window: %v", err)
	}
	if err := s.Launch(ctx, "opp-titled:"+itoa(index), dir, "sleep 30"); err != nil {
		t.Fatalf("launch: %v", err)
	}

	windows, err := s.Windows(ctx, "opp-titled")
	if err != nil || len(windows) != 2 {
		t.Fatalf("windows = %v, err = %v", windows, err)
	}
	if windows[1].Name != "codex" || windows[1].Agent {
		t.Fatalf("the titled window is %+v, want codex and not the session's agent", windows[1])
	}
}

// A launch that fails says which window, never what was launched: the
// command line carries the person's first task, and this error is logged and
// sent back as `command.failed`'s detail.
func TestAFailedLaunchKeepsTheCommandOutOfItsError(t *testing.T) {
	s := server(t)
	ctx := context.Background()
	dir := t.TempDir()
	if err := s.Create(ctx, "opp-secret", dir, "", nil); err != nil {
		t.Fatal(err)
	}

	err := s.Launch(ctx, "opp-secret:9", dir, "codex 'the private first task'")

	if err == nil {
		t.Fatal("a launch into a window that does not exist succeeded")
	}
	if strings.Contains(err.Error(), "private first task") || !strings.Contains(err.Error(), "opp-secret:9") {
		t.Fatalf("err = %v, want the window named and the command left out", err)
	}
}
