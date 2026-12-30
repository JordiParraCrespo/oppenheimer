// Package chrome is app.Browsers: a Chrome or Chromium per bot, started
// headless on the bot's first open with a profile of its own under the
// runner home, and driven over the DevTools protocol. The bot reads the page
// as a list of elements with refs and acts on a ref; a picture of the page
// is its second sense.
package chrome

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

var _ app.Browsers = (*Browsers)(nil)

const (
	viewportWidth  = 1280
	viewportHeight = 800
	// startTimeout bounds a browser's start, loadTimeout a page's load, and
	// callTimeout one question to the browser.
	startTimeout = 20 * time.Second
	loadTimeout  = 15 * time.Second
	callTimeout  = 20 * time.Second
	// closeTimeout is how long a browser asked to close is waited for.
	closeTimeout = 5 * time.Second
	// settle is how long the page is left after an action before it is read:
	// a click answered with the page as it was says nothing happened.
	settle = 400 * time.Millisecond
	// The most of each part of a page that is answered, as the link's
	// browser.page states them.
	urlMax   = 2048
	titleMax = 300
	roleMax  = 32
	nameMax  = 200
	// idleFor is how long a browser nobody acts in is kept.
	idleFor = 20 * time.Minute
	// submitWait is how long a submit waits for its confirmation to show.
	submitWait = 20 * time.Second
)

var refPattern = regexp.MustCompile(`^e[1-9][0-9]{0,3}$`)

// worldName is the script world of the runner's own on every page.
const worldName = "oppenheimer"

const profileFlag = "--user-data-dir="

// candidates are the programs tried, in order, when Options names none.
var candidates = []string{
	"google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge",
	"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
	"/Applications/Chromium.app/Contents/MacOS/Chromium",
	"/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
}

// Options are what the composition root knows.
type Options struct {
	// Dir is where the bots' profiles live, one folder each.
	Dir string
	// Program is the browser to start; empty looks for one.
	Program string
	// Display and Wayland are the host's X display and Wayland socket, where
	// a handoff shows the browser to the person; on a Mac the browser opens
	// on the desktop the runner's account is signed in to.
	Display string
	Wayland string
}

// canShow is whether a handoff has a screen to open a window on.
func (o Options) canShow() bool {
	return runtime.GOOS == "darwin" || o.Display != "" || o.Wayland != ""
}

// Browsers is the bots' browsers on this host.
type Browsers struct {
	opts Options

	mu        sync.Mutex
	instances map[string]*instance
	// states numbers page states across every browser this runner starts,
	// from a random start: a page state is never named twice, so an
	// approval for a closed browser's page cannot pass on a new one's.
	states atomic.Int64
}

// New builds the adapter. Nothing is started until a bot opens a page.
func New(opts Options) *Browsers {
	b := &Browsers{opts: opts, instances: map[string]*instance{}}
	b.states.Store(firstState())
	return b
}

// Available is the program that would be started.
func (b *Browsers) Available() (string, error) {
	if b.opts.Program != "" {
		return b.opts.Program, nil
	}
	for _, candidate := range candidates {
		if strings.Contains(candidate, "/") {
			if _, err := os.Stat(candidate); err == nil {
				return candidate, nil
			}
			continue
		}
		if path, err := exec.LookPath(candidate); err == nil {
			return path, nil
		}
	}
	hint := "sudo apt install chromium"
	if runtime.GOOS == "darwin" {
		hint = "install Google Chrome"
	}
	return "", fmt.Errorf("%w: neither Chrome, Chromium nor Edge is installed (%s)", domain.ErrNoBrowser, hint)
}

// Act does one action in the browser req names and answers with the page.
func (b *Browsers) Act(ctx context.Context, req domain.BrowserRequest) (domain.BrowserPage, error) {
	b.mu.Lock()
	b.reapLocked(req.Browser)
	inst := b.instances[req.Browser]
	if inst == nil {
		if req.Action == domain.BrowserClose {
			b.mu.Unlock()
			return domain.BrowserPage{Closed: true}, nil
		}
		if req.Action != domain.BrowserOpen {
			b.mu.Unlock()
			return domain.BrowserPage{}, fmt.Errorf("%w: open an address first", domain.ErrBrowserNotOpen)
		}
		// used is set here, before the lock is let go: another bot's action
		// must not reap a browser that has not started yet.
		inst = &instance{dir: filepath.Join(b.opts.Dir, req.Browser), used: time.Now(), states: &b.states}
		b.instances[req.Browser] = inst
	}
	b.mu.Unlock()

	inst.mu.Lock()
	defer inst.mu.Unlock()
	inst.used = time.Now()

	if inst.held != nil {
		if !inst.held.returned() {
			return domain.BrowserPage{}, fmt.Errorf("%w: they close its window when they are done", domain.ErrBrowserHeld)
		}
		if err := inst.takeBack(ctx, b, req); err != nil {
			inst.stop()
			b.forget(req.Browser, inst)
			return domain.BrowserPage{}, err
		}
	}
	if req.Action == domain.BrowserClose {
		inst.stop()
		b.forget(req.Browser, inst)
		return domain.BrowserPage{Closed: true}, nil
	}
	if req.Action == domain.BrowserHandoff {
		return inst.handOff(ctx, b)
	}
	if inst.conn == nil {
		program, err := b.Available()
		if err != nil {
			b.forget(req.Browser, inst)
			return domain.BrowserPage{}, err
		}
		if err := inst.start(ctx, program, ""); err != nil {
			inst.stop()
			b.forget(req.Browser, inst)
			return domain.BrowserPage{}, err
		}
	}
	page, err := inst.act(ctx, req)
	if err != nil && inst.conn != nil && inst.conn.closedErr() != nil {
		// The browser itself is gone: the next open starts a fresh one.
		inst.stop()
		b.forget(req.Browser, inst)
	}
	return page, err
}

// CloseAll ends every bot's browser, for a host whose owner turned browser
// use off while some were open.
func (b *Browsers) CloseAll() {
	b.mu.Lock()
	open := b.instances
	b.instances = map[string]*instance{}
	b.mu.Unlock()
	for _, inst := range open {
		inst.mu.Lock()
		inst.stop()
		inst.mu.Unlock()
	}
}

func (b *Browsers) forget(id string, inst *instance) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.instances[id] == inst {
		delete(b.instances, id)
	}
}

// reapLocked ends the browsers nobody acted in for idleFor, but not keep's.
func (b *Browsers) reapLocked(keep string) {
	for id, inst := range b.instances {
		if id == keep || !inst.mu.TryLock() {
			continue
		}
		if time.Since(inst.used) > idleFor && (inst.held == nil || inst.held.returned()) {
			inst.stop()
			delete(b.instances, id)
		}
		inst.mu.Unlock()
	}
}
