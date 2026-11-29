package chrome

// A handoff gives a bot's browser to the person on the host, to sign in
// where the bot must not: the same profile, at the page the bot was on, in a
// window on the host's screen. The bot is refused every action until they
// close that window; the next action then takes the browser back, headless
// again, at the page they left, with the cookies they signed in with.
// Nothing they type passes through the runner: the window is theirs.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// onTheDesktop is the screen of a Mac's signed-in desktop: the browser opens
// there with the runner's own environment.
const onTheDesktop = "desktop"

// watchEvery is how often a handed-off window is looked at.
const watchEvery = 300 * time.Millisecond

// handoff is a browser the person on the host has.
type handoff struct {
	done chan struct{}

	mu   sync.Mutex
	last string
	jar  []cookie
	tab  tabState
}

// returned is whether the person closed the window.
func (h *handoff) returned() bool {
	select {
	case <-h.done:
		return true
	default:
		return false
	}
}

// where is the last web address the window showed, and the cookies and
// tab storage it held then.
func (h *handoff) where() (string, []cookie, tabState) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.last, h.jar, h.tab
}

// screen is how start is told where the window goes.
func (o Options) screen() string {
	switch {
	case o.Display != "":
		return "DISPLAY=" + o.Display
	case o.Wayland != "":
		return "WAYLAND_DISPLAY=" + o.Wayland
	}
	return onTheDesktop
}

// handOff closes the bot's headless browser, which writes its profile, and
// opens the same profile in a window at the page it was on.
func (i *instance) handOff(ctx context.Context, b *Browsers) (domain.BrowserPage, error) {
	if !b.opts.canShow() {
		return domain.BrowserPage{}, fmt.Errorf("%w: the runner sees no display here (DISPLAY or WAYLAND_DISPLAY)", domain.ErrBrowserNoScreen)
	}
	if i.conn == nil {
		return domain.BrowserPage{}, fmt.Errorf("%w: open the sign-in page first", domain.ErrBrowserNotOpen)
	}
	address, err := i.address(ctx)
	if err != nil {
		return domain.BrowserPage{}, err
	}
	if !webAddress(address) {
		return domain.BrowserPage{}, fmt.Errorf("%w: the browser is on no web page to hand over", domain.ErrBrowserNotOpen)
	}
	jar := i.cookies(ctx)
	tab := i.tabStorage(ctx, i.session)
	program, err := b.Available()
	if err != nil {
		return domain.BrowserPage{}, err
	}
	i.stop()
	if err := i.start(ctx, program, b.opts.screen()); err != nil {
		i.stop()
		return domain.BrowserPage{}, err
	}
	i.setCookies(ctx, jar)
	if err := i.openWith(ctx, address, tab); err != nil {
		i.stop()
		return domain.BrowserPage{}, err
	}
	held := &handoff{done: make(chan struct{}), last: address, jar: jar, tab: tab}
	i.held = held
	i.personHas.Store(true)
	i.listed = nil
	go watch(i.conn, i.session, held) //nolint:gosec // lives as long as the window, not the call that opened it
	return domain.BrowserPage{URL: cutUnits(address, urlMax), HandedOff: true}, nil
}

// watch follows the person's window until they close it: the last web
// address it showed, and its cookies, are what the bot carries on from.
func watch(conn *cdp, session string, held *handoff) {
	defer close(held.done)
	for {
		ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
		var targets struct {
			TargetInfos []struct {
				Type string `json:"type"`
				URL  string `json:"url"`
			} `json:"targetInfos"`
		}
		err := conn.call(ctx, "", "Target.getTargets", nil, &targets)
		if err != nil {
			cancel()
			return
		}
		open := false
		for _, info := range targets.TargetInfos {
			if info.Type != "page" {
				continue
			}
			open = true
			if webAddress(info.URL) {
				jar := cookiesOf(ctx, conn)
				tab, read := tabStorageOf(ctx, conn, session)
				held.mu.Lock()
				held.last = info.URL
				if jar != nil {
					held.jar = jar
				}
				if read {
					held.tab = tab
				}
				held.mu.Unlock()
			}
			break
		}
		cancel()
		// A Mac keeps the browser running with no window: no page is closed.
		if !open {
			return
		}
		time.Sleep(watchEvery)
	}
}

// takeBack ends the person's window and starts the bot's browser again at
// the page they left, with their cookies. A browser started for an open goes
// where the open says instead.
func (i *instance) takeBack(ctx context.Context, b *Browsers, req domain.BrowserRequest) error {
	address, jar, tab := i.held.where()
	i.stop()
	i.held = nil
	i.personHas.Store(false)
	if req.Action == domain.BrowserClose {
		return nil
	}
	program, err := b.Available()
	if err != nil {
		return err
	}
	if err := i.start(ctx, program, ""); err != nil {
		return err
	}
	i.setCookies(ctx, jar)
	if req.Action == domain.BrowserOpen {
		return nil
	}
	return i.openWith(ctx, address, tab)
}

// tabState is a tab's session storage, for the origin it was on: a sign-in
// often keeps its state there (an OAuth transaction, a PKCE verifier, a
// token), and a new browser starts with none. Like the cookies it is held
// in memory across the restart only, never written or sent on the link.
type tabState struct {
	Origin string            `json:"origin"`
	Items  map[string]string `json:"items"`
}

// tabStorageMax bounds what is carried: a page fills its storage at will.
const tabStorageMax = 1 << 20

const tabStorageScript = `(function () {
  var items = {};
  for (var i = 0; i < sessionStorage.length; i++) {
    var key = sessionStorage.key(i);
    items[key] = sessionStorage.getItem(key);
  }
  return JSON.stringify({ origin: location.origin, items: items });
})()`

func (i *instance) tabStorage(ctx context.Context, session string) tabState {
	callCtx, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()
	tab, _ := tabStorageOf(callCtx, i.conn, session)
	return tab
}

// tabStorageOf reads the session storage of the page session is attached to;
// read is false when it could not be read or is larger than is carried.
func tabStorageOf(ctx context.Context, conn *cdp, session string) (tabState, bool) {
	var out struct {
		Result struct {
			Value string `json:"value"`
		} `json:"result"`
	}
	if conn.call(ctx, session, "Runtime.evaluate",
		map[string]any{"expression": tabStorageScript, "returnByValue": true}, &out) != nil {
		return tabState{}, false
	}
	if len(out.Result.Value) > tabStorageMax {
		return tabState{}, false
	}
	var tab tabState
	if json.Unmarshal([]byte(out.Result.Value), &tab) != nil || !webAddress(tab.Origin) {
		return tabState{}, false
	}
	return tab, true
}

// openWith goes to address with the tab's session storage put back first,
// before the page's own scripts run, for its origin only. The script that
// puts it back is removed once the page has loaded.
func (i *instance) openWith(ctx context.Context, address string, tab tabState) error {
	identifier := ""
	if len(tab.Items) > 0 {
		items, err := json.Marshal(tab.Items)
		if err != nil {
			return err
		}
		origin, _ := json.Marshal(tab.Origin)
		source := "(function (origin, items) { if (location.origin !== origin) return;" +
			" for (var key in items) if (sessionStorage.getItem(key) === null) sessionStorage.setItem(key, items[key]); })(" +
			string(origin) + "," + string(items) + ");"
		var added struct {
			Identifier string `json:"identifier"`
		}
		if err := i.call(ctx, "Page.addScriptToEvaluateOnNewDocument", map[string]any{"source": source}, &added); err != nil {
			return err
		}
		identifier = added.Identifier
	}
	if err := i.call(ctx, "Page.navigate", map[string]any{"url": address}, nil); err != nil {
		return err
	}
	i.waitLoaded(ctx)
	if identifier != "" {
		_ = i.call(ctx, "Page.removeScriptToEvaluateOnNewDocument", map[string]any{"identifier": identifier}, nil)
	}
	return nil
}

func webAddress(raw string) bool {
	parsed, err := url.Parse(raw)
	return err == nil && parsed.Host != "" && (parsed.Scheme == "http" || parsed.Scheme == "https")
}

// cookie is a cookie as the browser answers it, in the fields it takes back.
// A session cookie (a sign-in, often) would not outlive the browser that set
// it, so the cookies are carried across the restart by hand, never written
// anywhere and never sent on the link.
type cookie struct {
	Name         string          `json:"name"`
	Value        string          `json:"value"`
	Domain       string          `json:"domain"`
	Path         string          `json:"path"`
	Expires      float64         `json:"expires,omitempty"`
	HTTPOnly     bool            `json:"httpOnly"`
	Secure       bool            `json:"secure"`
	Session      bool            `json:"session,omitempty"`
	SameSite     string          `json:"sameSite,omitempty"`
	Priority     string          `json:"priority,omitempty"`
	SourceScheme string          `json:"sourceScheme,omitempty"`
	PartitionKey json.RawMessage `json:"partitionKey,omitempty"`
}

func (i *instance) cookies(ctx context.Context) []cookie {
	if i.conn == nil {
		return nil
	}
	callCtx, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()
	return cookiesOf(callCtx, i.conn)
}

func cookiesOf(ctx context.Context, conn *cdp) []cookie {
	var jar struct {
		Cookies []cookie `json:"cookies"`
	}
	if conn.call(ctx, "", "Storage.getCookies", nil, &jar) != nil {
		return nil
	}
	return jar.Cookies
}

// setCookies gives the browser back the cookies of the one before it. One it
// refuses is left out: the profile still holds every lasting one.
func (i *instance) setCookies(ctx context.Context, jar []cookie) {
	if len(jar) == 0 {
		return
	}
	params := make([]map[string]any, 0, len(jar))
	for _, c := range jar {
		param := map[string]any{
			"name": c.Name, "value": c.Value, "domain": c.Domain, "path": c.Path,
			"httpOnly": c.HTTPOnly, "secure": c.Secure,
		}
		if !c.Session && c.Expires > 0 {
			param["expires"] = c.Expires
		}
		if c.SameSite != "" {
			param["sameSite"] = c.SameSite
		}
		if c.Priority != "" {
			param["priority"] = c.Priority
		}
		if c.SourceScheme != "" {
			param["sourceScheme"] = c.SourceScheme
		}
		params = append(params, param)
	}
	callCtx, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()
	if i.conn.call(callCtx, "", "Storage.setCookies", map[string]any{"cookies": params}, nil) == nil {
		return
	}
	for _, param := range params {
		_ = i.conn.call(callCtx, "", "Storage.setCookies", map[string]any{"cookies": []any{param}}, nil)
	}
}
