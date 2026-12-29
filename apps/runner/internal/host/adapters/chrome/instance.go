package chrome

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// instance is one bot's browser.
type instance struct {
	dir string

	mu      sync.Mutex
	used    time.Time
	cmd     *exec.Cmd
	conn    *cdp
	session string
	// snapshot counts the pages answered; listed is what the last one listed
	// under each ref. An action on a ref is checked against both.
	snapshot int64
	states   *atomic.Int64
	listed   map[string]control
	// held is set while the person on the host has the browser.
	held *handoff
	// kept is the tab's session storage on each origin it was on, for a
	// handoff to carry across the browser's restarts.
	kept     keptTabs
	contexts contextOrigins
	// personHas is read by the browser's event reader, which holds no lock.
	personHas atomic.Bool
}

// control is an element as the last page listed it.
type control struct {
	role, name    string
	consequential bool
}

// snapshotName is how page state n is named on the wire.
func snapshotName(n int64) string { return "p" + strconv.FormatInt(n, 10) }

// firstState is where a runner's page states start: random within the
// wire's nine digits, with room for half a billion reads after it, so one
// runner's names do not repeat another start's.
func firstState() int64 {
	offset, err := rand.Int(rand.Reader, big.NewInt(400_000_000))
	if err != nil {
		return 100_000_000 + time.Now().UnixNano()%400_000_000
	}
	return 100_000_000 + offset.Int64()
}

func (c *cdp) closedErr() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.closed
}

// start launches the browser on the profile and attaches to its page:
// headless for the bot, or in a window on display for the person (a handoff;
// "" is headless).
func (i *instance) start(ctx context.Context, program, display string) error {
	if err := os.MkdirAll(i.dir, 0o700); err != nil {
		return err
	}
	i.endLeftover()
	// The browser reads commands on its descriptor 3 and answers on 4.
	commandsOut, commandsIn, err := os.Pipe()
	if err != nil {
		return err
	}
	answersOut, answersIn, err := os.Pipe()
	if err != nil {
		_ = commandsOut.Close()
		_ = commandsIn.Close()
		return err
	}
	headed := display != ""
	args := []string{
		"--remote-debugging-pipe", profileFlag + i.dir,
		"--no-first-run", "--no-default-browser-check", "--disable-gpu",
		"--password-store=basic", "--use-mock-keychain",
		"--window-size=" + strconv.Itoa(viewportWidth) + "," + strconv.Itoa(viewportHeight),
		"about:blank",
	}
	if !headed {
		args = append([]string{"--headless=new"}, args...)
	}
	if os.Geteuid() == 0 {
		// Chrome refuses its sandbox as root. The runner itself refuses to
		// run as root (HOST_002); this is for containers and tests.
		args = append([]string{"--no-sandbox"}, args...)
	}
	// Not bound to ctx: the browser outlives the action that first needed it.
	cmd := exec.Command(program, args...) //nolint:gosec,noctx // a browser found on this host, fixed arguments
	tieToRunner(cmd)
	if headed && display != onTheDesktop {
		cmd.Env = append(os.Environ(), display)
	}
	cmd.ExtraFiles = []*os.File{commandsOut, answersIn}
	err = cmd.Start()
	_ = commandsOut.Close()
	_ = answersIn.Close()
	if err != nil {
		_ = commandsIn.Close()
		_ = answersOut.Close()
		return fmt.Errorf("%w: start %s: %w", domain.ErrNoBrowser, program, err)
	}
	i.cmd = cmd
	i.conn = newCDP(commandsIn, answersOut, i.onEvent)
	conn := i.conn
	_ = os.WriteFile(filepath.Join(i.dir, "runner.pid"), []byte(strconv.Itoa(cmd.Process.Pid)), 0o600)

	startCtx, cancel := context.WithTimeout(ctx, startTimeout)
	defer cancel()
	// A page saves nothing on the host: a download is refused.
	if err := conn.call(startCtx, "", "Browser.setDownloadBehavior", map[string]any{"behavior": "deny"}, nil); err != nil {
		return fmt.Errorf("the browser did not start: %w", err)
	}
	target, err := firstPage(startCtx, conn)
	if err != nil {
		return err
	}
	var attached struct {
		SessionID string `json:"sessionId"`
	}
	if err := conn.call(startCtx, "", "Target.attachToTarget",
		map[string]any{"targetId": target, "flatten": true}, &attached); err != nil {
		return err
	}
	i.session = attached.SessionID
	if err := i.call(startCtx, "Page.enable", nil, nil); err != nil {
		return err
	}
	// Each page hands over its tab storage as it writes it (keepScript), for
	// a handoff to carry.
	if err := i.call(startCtx, "Runtime.addBinding", map[string]any{"name": keepBinding}, nil); err != nil {
		return err
	}
	if err := i.call(startCtx, "Runtime.enable", nil, nil); err != nil {
		return err
	}
	if err := i.call(startCtx, "Page.addScriptToEvaluateOnNewDocument", map[string]any{"source": keepScript}, nil); err != nil {
		return err
	}
	if headed {
		return nil
	}
	return i.call(startCtx, "Emulation.setDeviceMetricsOverride", map[string]any{
		"width": viewportWidth, "height": viewportHeight, "deviceScaleFactor": 1, "mobile": false,
	}, nil)
}

// firstPage is the page the browser opened with, which may be a moment
// after it first answers.
func firstPage(ctx context.Context, conn *cdp) (string, error) {
	for {
		var targets struct {
			TargetInfos []struct {
				TargetID string `json:"targetId"`
				Type     string `json:"type"`
			} `json:"targetInfos"`
		}
		if err := conn.call(ctx, "", "Target.getTargets", nil, &targets); err != nil {
			return "", err
		}
		for _, info := range targets.TargetInfos {
			if info.Type == "page" {
				return info.TargetID, nil
			}
		}
		if err := sleep(ctx, 100*time.Millisecond); err != nil {
			return "", errors.New("the browser opened no page")
		}
	}
}

// endLeftover ends a browser an earlier runner left on this profile: where
// the kernel does not end a child with its parent, it would hold the profile.
// The pid file may be older than a restart of the machine, so the process is
// ended only when it is a browser on this very profile.
func (i *instance) endLeftover() {
	pidFile := filepath.Join(i.dir, "runner.pid")
	raw, err := os.ReadFile(pidFile) //nolint:gosec // the profile this runner made
	if err != nil {
		return
	}
	_ = os.Remove(pidFile)
	pid, err := strconv.Atoi(strings.TrimSpace(string(raw)))
	if err != nil || pid <= 1 {
		return
	}
	command, err := exec.Command("ps", "-ww", "-o", "command=", "-p", strconv.Itoa(pid)).Output() //nolint:gosec,noctx // a number
	if err != nil || !runsOnProfile(string(command), i.dir) {
		return
	}
	// The group, which is the browser and its helpers.
	_ = syscall.Kill(-pid, syscall.SIGKILL)
}

// runsOnProfile is whether a process's command line is a browser started on
// the profile dir.
func runsOnProfile(command, dir string) bool {
	for _, field := range strings.Fields(command) {
		if field == profileFlag+dir {
			return true
		}
	}
	return false
}

// onEvent answers a page's dialog at once: an alert left open stops every
// later question to the page.
func (i *instance) onEvent(session, method string, params json.RawMessage) {
	switch method {
	case "Runtime.executionContextCreated":
		i.contexts.created(params)
		return
	case "Runtime.executionContextsCleared":
		i.contexts.cleared()
		return
	case "Runtime.bindingCalled":
		if tab, ok := i.contexts.keptFrom(params); ok {
			i.kept.keep(tab)
		}
		return
	}
	if method != "Page.javascriptDialogOpening" {
		return
	}
	conn := i.conn
	if conn == nil || i.personHas.Load() {
		return
	}
	crash.Go("closing a page's dialog", func() {
		ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
		defer cancel()
		_ = conn.call(ctx, session, "Page.handleJavaScriptDialog", map[string]any{"accept": true}, nil)
	})
}

// stop asks the browser to close, which is when it writes its cookies to the
// profile, and ends it when it has not gone within closeTimeout.
func (i *instance) stop() {
	exited := make(chan struct{})
	if i.cmd != nil && i.cmd.Process != nil {
		cmd := i.cmd
		crash.Go("waiting for the browser to end", func() {
			defer close(exited)
			_ = cmd.Wait()
		})
	} else {
		close(exited)
	}
	if i.conn != nil {
		ctx, cancel := context.WithTimeout(context.Background(), closeTimeout)
		if i.conn.call(ctx, "", "Browser.close", nil, nil) == nil {
			select {
			case <-exited:
			case <-ctx.Done():
			}
		}
		cancel()
		i.conn.close()
		i.conn = nil
	}
	if i.cmd != nil && i.cmd.Process != nil {
		_ = syscall.Kill(-i.cmd.Process.Pid, syscall.SIGKILL)
		<-exited
		i.cmd = nil
	}
	_ = os.Remove(filepath.Join(i.dir, "runner.pid"))
}

func (i *instance) call(ctx context.Context, method string, params, out any) error {
	callCtx, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()
	return i.conn.call(callCtx, i.session, method, params, out)
}

// eval runs an expression against the page and answers its string value.
// It runs in a world of the runner's own: it sees the page's document but
// none of the page's scripts, so a page cannot swap the functions the
// runner's scripts call and answer in their place.
func (i *instance) eval(ctx context.Context, expression string) (string, error) {
	var tree struct {
		FrameTree struct {
			Frame struct {
				ID  string `json:"id"`
				URL string `json:"url"`
			} `json:"frame"`
		} `json:"frameTree"`
	}
	if err := i.call(ctx, "Page.getFrameTree", nil, &tree); err != nil {
		return "", err
	}
	var world struct {
		ExecutionContextID int `json:"executionContextId"`
	}
	if err := i.call(ctx, "Page.createIsolatedWorld",
		map[string]any{"frameId": tree.FrameTree.Frame.ID, "worldName": worldName}, &world); err != nil {
		return "", err
	}
	var out struct {
		Result struct {
			Value any `json:"value"`
		} `json:"result"`
		ExceptionDetails *struct {
			Text string `json:"text"`
		} `json:"exceptionDetails"`
	}
	if err := i.call(ctx, "Runtime.evaluate", map[string]any{
		"expression": expression, "returnByValue": true, "contextId": world.ExecutionContextID,
	}, &out); err != nil {
		return "", err
	}
	if out.ExceptionDetails != nil {
		return "", fmt.Errorf("the page refused: %s", out.ExceptionDetails.Text)
	}
	switch value := out.Result.Value.(type) {
	case string:
		return value, nil
	case bool:
		return strconv.FormatBool(value), nil
	}
	return "", nil
}
