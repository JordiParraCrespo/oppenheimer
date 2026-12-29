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
	"strconv"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/wiretext"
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
	// kept is the instance's: the window's pages keep their storage there too.
	kept *keptTabs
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

// where is the last web address the window showed, and the cookies it held then.
func (h *handoff) where() (string, []cookie) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.last, h.jar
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
	i.kept.keep(i.tabStorage(ctx, i.session))
	tabs := i.kept.all()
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
	if err := i.openWith(ctx, address, tabs); err != nil {
		i.stop()
		return domain.BrowserPage{}, err
	}
	held := &handoff{done: make(chan struct{}), last: address, jar: jar, kept: &i.kept}
	i.held = held
	i.personHas.Store(true)
	i.listed = nil
	conn, session := i.conn, i.session
	crash.Go("watching a browser window handed over", func() { watch(conn, session, held) })
	return domain.BrowserPage{URL: wiretext.Fit(address, urlMax), HandedOff: true}, nil
}

// watch follows the person's window until they close it: the last web
// address it showed, and its cookies, are what the bot carries on from.
func watch(conn *cdp, session string, held *handoff) {
	defer close(held.done)
	for {
		ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
		address, open, err := openPage(ctx, conn)
		if err != nil {
			cancel()
			return
		}
		if webAddress(address) {
			// The address and the cookies are kept together, or not at
			// all: a page kept without the cookies it was reached with
			// would come back signed out.
			jar := cookiesOf(ctx, conn)
			// A browser whose last window is closing still answers, with the
			// session cookies already dropped: cookies read are the window's
			// only when it is still open after them.
			_, still, err := openPage(ctx, conn)
			if jar != nil && still && err == nil {
				held.mu.Lock()
				held.last, held.jar = address, jar
				held.mu.Unlock()
			}
			// Last, because it waits on the page: one showing an alert, or
			// busy, does not answer.
			if tab, read := tabStorageOf(ctx, conn, session); read {
				held.kept.keep(tab)
			}
		}
		cancel()
		// A Mac keeps the browser running with no window: no page is closed.
		if !open {
			return
		}
		time.Sleep(watchEvery)
	}
}

// openPage is the address of the window's page, and whether one is open.
func openPage(ctx context.Context, conn *cdp) (address string, open bool, err error) {
	var targets struct {
		TargetInfos []struct {
			Type string `json:"type"`
			URL  string `json:"url"`
		} `json:"targetInfos"`
	}
	if err := conn.call(ctx, "", "Target.getTargets", nil, &targets); err != nil {
		return "", false, err
	}
	for _, info := range targets.TargetInfos {
		if info.Type == "page" {
			return info.URL, true, nil
		}
	}
	return "", false, nil
}

// takeBack ends the person's window and starts the bot's browser again at
// the page they left, with their cookies. A browser started for an open goes
// where the open says instead.
func (i *instance) takeBack(ctx context.Context, b *Browsers, req domain.BrowserRequest) error {
	address, jar := i.held.where()
	tabs := i.kept.all()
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
	// The tab's storage goes back whichever page comes next: the one the
	// person left, or the one an open names.
	if err := i.restoreTabs(ctx, tabs); err != nil {
		return err
	}
	if req.Action == domain.BrowserOpen {
		return nil
	}
	return i.navigate(ctx, address)
}

// tabState is a tab's session storage on one origin: a sign-in often keeps
// its state there (an OAuth transaction, a PKCE verifier, a token), and a
// new browser starts with none. Like the cookies it is held in memory
// across a restart only, never written or sent on the link.
type tabState struct {
	Origin string            `json:"origin"`
	Items  map[string]string `json:"items"`
}

// tabStorages is a tab's session storage on every origin it was read on, so
// an app's OAuth state survives a handoff made after it sent the tab on to
// its identity provider: the callback comes back to the app's origin.
type tabStorages map[string]map[string]string

// tabStorageMax bounds what is carried: a page fills its storage at will.
const tabStorageMax = 1 << 20

// with is the storages with tab's origin as it is now; what would take them
// past tabStorageMax leaves them as they were.
func (s tabStorages) with(tab tabState) tabStorages {
	if !webAddress(tab.Origin) {
		return s
	}
	next := tabStorages{}
	for origin, items := range s {
		next[origin] = items
	}
	next[tab.Origin] = tab.Items
	if raw, err := json.Marshal(next); err != nil || len(raw) > tabStorageMax {
		return s
	}
	return next
}

// tabStorageScript reads the page's session storage. It runs in the runner's
// own script world, where the page's scripts cannot replace what it calls,
// and names no origin: the origin is the browser's, from the frame tree.
const tabStorageScript = `(function () {
  var items = {};
  for (var i = 0; i < sessionStorage.length; i++) {
    var key = sessionStorage.key(i);
    items[key] = sessionStorage.getItem(key);
  }
  return JSON.stringify(items);
})()`

func (i *instance) tabStorage(ctx context.Context, session string) tabState {
	callCtx, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()
	tab, _ := tabStorageOf(callCtx, i.conn, session)
	return tab
}

// keptTabs is the tab's session storage on every origin it was on, kept
// as each page is left (keepScript) and as it is read. Guarded: the
// browser's event reader writes it.
type keptTabs struct {
	mu   sync.Mutex
	tabs tabStorages
}

func (k *keptTabs) keep(tab tabState) {
	k.mu.Lock()
	defer k.mu.Unlock()
	k.tabs = k.tabs.with(tab)
}

func (k *keptTabs) all() tabStorages {
	k.mu.Lock()
	defer k.mu.Unlock()
	return k.tabs
}

// restoredMarker is the key a restored origin's storage carries for the rest
// of the browser's start; it is never itself carried.
const restoredMarker = "oppenheimer.restored"

// keepBinding is what keepScript calls with a page's session storage.
const keepBinding = "oppenheimerKeepTab"

// keepScript runs on every page, before the page's own scripts, and hands
// the runner the page's session storage each time the page writes it. An
// app that keeps its OAuth state and sends the tab on to its identity
// provider in the same breath leaves no other trace of it, and the browser
// gives no way to read an origin's storage once the tab has left it. It
// runs in the page's world, where the writes are, so the page can call the
// binding too; what it sends is filed under the origin the browser names
// for the calling context, never one the page names, so a page can only
// ever say what its own origin's storage holds, which it could write anyway.
const keepScript = `(function () {
  var keep = window.` + keepBinding + `;
  if (typeof keep !== 'function') return;
  var proto = Storage.prototype;
  function report(store) {
    if (store !== window.sessionStorage) return;
    try {
      var items = {};
      for (var i = 0; i < store.length; i++) {
        var key = store.key(i);
        items[key] = store.getItem(key);
      }
      keep(JSON.stringify(items));
    } catch (e) {}
  }
  ['setItem', 'removeItem', 'clear'].forEach(function (name) {
    var original = proto[name];
    proto[name] = function () {
      var result = original.apply(this, arguments);
      report(this);
      return result;
    };
  });
  try { report(window.sessionStorage); } catch (e) {}
})();`

// contextOrigins is the origin the browser names for each script context of
// the page, from its own events: what keepScript reports is filed under it.
type contextOrigins struct {
	mu   sync.Mutex
	byID map[int]string
}

// contextsMax bounds the map: a page can make frames at will.
const contextsMax = 256

func (c *contextOrigins) created(params json.RawMessage) {
	var event struct {
		Context struct {
			ID     int    `json:"id"`
			Origin string `json:"origin"`
		} `json:"context"`
	}
	if json.Unmarshal(params, &event) != nil {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.byID == nil || len(c.byID) >= contextsMax {
		c.byID = map[int]string{}
	}
	c.byID[event.Context.ID] = event.Context.Origin
}

func (c *contextOrigins) cleared() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.byID = nil
}

// keptFrom is a page's storage as keepScript reported it, under the origin
// of the context that called.
func (c *contextOrigins) keptFrom(params json.RawMessage) (tabState, bool) {
	var called struct {
		Name      string `json:"name"`
		Payload   string `json:"payload"`
		ContextID int    `json:"executionContextId"`
	}
	if json.Unmarshal(params, &called) != nil || called.Name != keepBinding || len(called.Payload) > tabStorageMax {
		return tabState{}, false
	}
	c.mu.Lock()
	origin := c.byID[called.ContextID]
	c.mu.Unlock()
	items := map[string]string{}
	if !webAddress(origin) || json.Unmarshal([]byte(called.Payload), &items) != nil {
		return tabState{}, false
	}
	delete(items, restoredMarker)
	return tabState{Origin: origin, Items: items}, true
}

// tabStorageOf reads the session storage of the page session is attached to;
// read is false when it could not be read or is larger than is carried.
func tabStorageOf(ctx context.Context, conn *cdp, session string) (tabState, bool) {
	var tree struct {
		FrameTree struct {
			Frame struct {
				ID             string `json:"id"`
				SecurityOrigin string `json:"securityOrigin"`
			} `json:"frame"`
		} `json:"frameTree"`
	}
	if conn.call(ctx, session, "Page.getFrameTree", nil, &tree) != nil {
		return tabState{}, false
	}
	origin := tree.FrameTree.Frame.SecurityOrigin
	if !webAddress(origin) {
		return tabState{}, false
	}
	var world struct {
		ExecutionContextID int `json:"executionContextId"`
	}
	if conn.call(ctx, session, "Page.createIsolatedWorld",
		map[string]any{"frameId": tree.FrameTree.Frame.ID, "worldName": worldName}, &world) != nil {
		return tabState{}, false
	}
	var out struct {
		Result struct {
			Value string `json:"value"`
		} `json:"result"`
	}
	if conn.call(ctx, session, "Runtime.evaluate", map[string]any{
		"expression": tabStorageScript, "returnByValue": true, "contextId": world.ExecutionContextID,
	}, &out) != nil || len(out.Result.Value) > tabStorageMax {
		return tabState{}, false
	}
	items := map[string]string{}
	if json.Unmarshal([]byte(out.Result.Value), &items) != nil {
		return tabState{}, false
	}
	delete(items, restoredMarker)
	return tabState{Origin: origin, Items: items}, true
}

// openWith goes to address with the tab's session storage put back first.
func (i *instance) openWith(ctx context.Context, address string, tabs tabStorages) error {
	if err := i.restoreTabs(ctx, tabs); err != nil {
		return err
	}
	return i.navigate(ctx, address)
}

// restoreTabs has every page this browser start opens put back the session
// storage its origin kept, before the page's own scripts run, once per
// origin: a later page of it may remove a key (a sign-out, a spent OAuth
// transaction) without it coming back. The marker that says so is in that
// origin's own storage, and is never itself carried.
func (i *instance) restoreTabs(ctx context.Context, tabs tabStorages) error {
	if len(tabs) == 0 {
		return nil
	}
	kept, err := json.Marshal(tabs)
	if err != nil {
		return err
	}
	source := "(function (kept, marker) { var items = kept[location.origin]; if (!items) return;" +
		" if (sessionStorage.getItem(marker) !== null) return;" +
		" for (var key in items) if (sessionStorage.getItem(key) === null) sessionStorage.setItem(key, items[key]);" +
		" sessionStorage.setItem(marker, '1'); })(" + string(kept) + "," + strconv.Quote(restoredMarker) + ");"
	return i.call(ctx, "Page.addScriptToEvaluateOnNewDocument", map[string]any{"source": source}, nil)
}

func (i *instance) navigate(ctx context.Context, address string) error {
	if err := i.call(ctx, "Page.navigate", map[string]any{"url": address}, nil); err != nil {
		return err
	}
	i.waitLoaded(ctx)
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

// cookiesOf is every cookie the browser holds; nil only when it could not
// be read, an empty jar otherwise.
func cookiesOf(ctx context.Context, conn *cdp) []cookie {
	var jar struct {
		Cookies []cookie `json:"cookies"`
	}
	if conn.call(ctx, "", "Storage.getCookies", nil, &jar) != nil {
		return nil
	}
	if jar.Cookies == nil {
		return []cookie{}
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
