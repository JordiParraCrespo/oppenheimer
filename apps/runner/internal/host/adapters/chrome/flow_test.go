package chrome

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// The fixtures here are a made-up shop and sign-in page served on loopback:
// no real account, payment or booking is ever reached.

func browsersFor(t *testing.T, opts Options) *Browsers {
	t.Helper()
	opts.Dir = t.TempDir()
	browsers := New(opts)
	if _, err := browsers.Available(); err != nil {
		t.Skipf("no browser: %v", err)
	}
	t.Cleanup(func() { browsers.CloseAll() })
	return browsers
}

func serve(t *testing.T, mux *http.ServeMux) string {
	t.Helper()
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	return server.URL
}

func page(html string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(html)) }
}

func opened(t *testing.T, ctx context.Context, browsers *Browsers, address string) domain.BrowserPage {
	t.Helper()
	open := request(domain.BrowserOpen)
	open.URL = address
	got, err := browsers.Act(ctx, open)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

const variants = `<!doctype html><title>Mug</title>
<button onclick="document.getElementById('out').innerText = 'Clicked: ' + this.innerText">Add small mug</button>
<button id="price" onclick="document.getElementById('out').innerText = 'Clicked: ' + this.innerText">Add for 10 euros</button>
<div id="slot"><button onclick="document.getElementById('out').innerText = 'Clicked: original'">Add to wishlist</button></div>
<p id="out"></p>
<script>
  // What a page does under the bot after it was read: it renames one
  // control, and puts a new one where another was.
  setTimeout(function () {
    document.getElementById('price').innerText = 'Add for 15 euros';
    document.getElementById('slot').innerHTML =
      '<button onclick="document.getElementById(\'out\').innerText = \'Clicked: replacement\'">Add to wishlist</button>';
  }, 1500);
</script>`

// A ref names the control the bot read, never whatever is there when it acts:
// a ref from an older page state, a control a page put in its place, and one
// that now says something else are each refused, and nothing is clicked. The
// regression is a click landing on a control the bot never saw.
func TestAStaleRefCannotClickAReplacementControl(t *testing.T) {
	browsers := browsersFor(t, Options{})
	mux := http.NewServeMux()
	mux.HandleFunc("/", page(variants))
	address := serve(t, mux)
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	first := opened(t, ctx, browsers, address)
	small := refOf(t, first, "button", "Add small mug")
	price := refOf(t, first, "button", "Add for 10 euros")
	wishlist := refOf(t, first, "button", "Add to wishlist")
	if first.Snapshot == "" {
		t.Fatal("the page names no snapshot")
	}

	// Each answer is a new page state; a ref from the one before is refused.
	again, err := browsers.Act(ctx, request(domain.BrowserRead))
	if err != nil {
		t.Fatal(err)
	}
	if again.Snapshot == first.Snapshot {
		t.Fatalf("two answers share snapshot %s", again.Snapshot)
	}
	old := request(domain.BrowserClick)
	old.Ref, old.Snapshot = small, first.Snapshot
	if _, err := browsers.Act(ctx, old); !errors.Is(err, domain.ErrBrowserStale) {
		t.Fatalf("a ref from %s on %s = %v, want ErrBrowserStale", first.Snapshot, again.Snapshot, err)
	}

	// Refs are numbered by position: one with no page state could name a
	// control of a later page, so it is refused rather than guessed.
	bare := request(domain.BrowserClick)
	bare.Ref = refOf(t, again, "button", "Add small mug")
	if _, err := browsers.Act(ctx, bare); !errors.Is(err, domain.ErrBrowserStale) {
		t.Fatalf("a ref with no snapshot = %v, want ErrBrowserStale", err)
	}

	// The page changes under the bot without being read again.
	if err := sleep(ctx, 2*time.Second); err != nil {
		t.Fatal(err)
	}
	for _, ref := range []string{price, wishlist} {
		click := request(domain.BrowserClick)
		click.Ref, click.Snapshot = ref, again.Snapshot
		if _, err := browsers.Act(ctx, click); !errors.Is(err, domain.ErrBrowserStale) {
			t.Fatalf("clicking %s after the page changed it = %v, want ErrBrowserStale", ref, err)
		}
	}
	read, err := browsers.Act(ctx, request(domain.BrowserRead))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(read.Text, "Clicked:") {
		t.Fatalf("a refused click clicked: %q", read.Text)
	}

	// Read afresh, the same control is clicked by its new ref.
	click := request(domain.BrowserClick)
	click.Ref, click.Snapshot = refOf(t, read, "button", "Add to wishlist"), read.Snapshot
	after, err := browsers.Act(ctx, click)
	if err != nil {
		t.Fatal(err)
	}
	if after.Snapshot == read.Snapshot {
		t.Fatal("a click left the snapshot as it was")
	}
	text, err := browsers.Act(ctx, request(domain.BrowserRead))
	if err != nil || !strings.Contains(text.Text, "Clicked: replacement") {
		t.Fatalf("after a fresh read the click = %q, %v", text.Text, err)
	}
}

// shop is a checkout whose total changes when the bot picks express
// shipping, and whose order endpoint counts what it was sent.
func shop(t *testing.T, receipt string) (string, *atomic.Int32) {
	t.Helper()
	var orders atomic.Int32
	mux := http.NewServeMux()
	mux.HandleFunc("GET /checkout", page(`<!doctype html><title>Checkout</title>
<p>Blue mug x 2</p><p id="total">Total: 42.00 EUR</p>
<button onclick="document.getElementById('total').innerText = 'Total: 49.00 EUR'">Express shipping</button>
<form method="post" action="/order"><label for="note">Note</label><input id="note" name="note">
<button>Place order</button></form>`))
	mux.HandleFunc("POST /order", func(w http.ResponseWriter, _ *http.Request) {
		n := orders.Add(1)
		_, _ = fmt.Fprintf(w, receipt, n)
	})
	return serve(t, mux) + "/checkout", &orders
}

// A purchase is a submit, approved with what it commits to. A plain click or
// Enter cannot place it; a submit approved on an older page state, or on a
// total the page no longer shows, places nothing; one on the page as it is
// places one order and says so only because the receipt shows. The
// regressions are an order placed at a price nobody approved, and an order
// placed by the browser permission alone.
func TestASubmitIsBoundToWhatWasApproved(t *testing.T) {
	browsers := browsersFor(t, Options{})
	checkout, orders := shop(t, `<!doctype html><title>Receipt</title><h1>Order confirmed</h1><p>Receipt R-%d</p>`)
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	reviewed := opened(t, ctx, browsers, checkout)
	place := refOf(t, reviewed, "button", "Place order")
	for _, element := range reviewed.Elements {
		if want := element.Name == "Place order"; element.Consequential != want {
			t.Fatalf("%s %q consequential = %v, want %v", element.Ref, element.Name, element.Consequential, want)
		}
	}

	click := request(domain.BrowserClick)
	click.Ref, click.Snapshot = place, reviewed.Snapshot
	if _, err := browsers.Act(ctx, click); !errors.Is(err, domain.ErrBrowserConsequential) {
		t.Fatalf("a plain click on Place order = %v, want ErrBrowserConsequential", err)
	}
	typed := request(domain.BrowserType)
	typed.Ref, typed.Snapshot, typed.Text = refOf(t, reviewed, "textbox", "Note"), reviewed.Snapshot, "leave at the door"
	afterTyping, err := browsers.Act(ctx, typed)
	if err != nil {
		t.Fatal(err)
	}
	enter := request(domain.BrowserKey)
	enter.Keys = []string{"enter"}
	if _, err := browsers.Act(ctx, enter); !errors.Is(err, domain.ErrBrowserConsequential) {
		t.Fatalf("Enter in the order form = %v, want ErrBrowserConsequential", err)
	}

	approved := request(domain.BrowserSubmit)
	approved.Ref, approved.Snapshot, approved.Label = place, afterTyping.Snapshot, "Place order"
	approved.Details, approved.Confirm = []string{"Total: 42.00 EUR", "Blue mug x 2"}, "Order confirmed"

	// The bot changes the total after the approval was given.
	express := request(domain.BrowserClick)
	express.Ref, express.Snapshot = refOf(t, afterTyping, "button", "Express shipping"), afterTyping.Snapshot
	changed, err := browsers.Act(ctx, express)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := browsers.Act(ctx, approved); !errors.Is(err, domain.ErrBrowserStale) {
		t.Fatalf("a submit approved on %s, on %s = %v, want ErrBrowserStale", approved.Snapshot, changed.Snapshot, err)
	}
	approved.Snapshot, approved.Ref = changed.Snapshot, refOf(t, changed, "button", "Place order")
	if _, err := browsers.Act(ctx, approved); !errors.Is(err, domain.ErrBrowserStale) {
		t.Fatalf("a submit approved at 42.00 on a page at 49.00 = %v, want ErrBrowserStale", err)
	}
	if n := orders.Load(); n != 0 {
		t.Fatalf("%d orders were placed by refused submits", n)
	}

	approved.Details = []string{"Total: 49.00 EUR", "Blue mug x 2"}
	done, err := browsers.Act(ctx, approved)
	if err != nil {
		t.Fatal(err)
	}
	if done.Submitted != domain.SubmitConfirmed || !strings.Contains(done.Title, "Receipt") {
		t.Fatalf("submit = %q on %q, want confirmed on the receipt", done.Submitted, done.Title)
	}
	if n := orders.Load(); n != 1 {
		t.Fatalf("%d orders, want 1", n)
	}
}

// A submit whose page never shows its confirmation is unconfirmed, not a
// success, and the runner does not click again; asking again with the same
// approval finds the page moved on and places nothing. The regression is a
// second order after a slow first one.
func TestAnAmbiguousSubmitIsUnconfirmedAndNotRetried(t *testing.T) {
	browsers := browsersFor(t, Options{})
	checkout, orders := shop(t, `<!doctype html><title>Checkout</title><p>Processing %d</p>`)
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	reviewed := opened(t, ctx, browsers, checkout)
	submit := request(domain.BrowserSubmit)
	submit.Ref, submit.Snapshot, submit.Label = refOf(t, reviewed, "button", "Place order"), reviewed.Snapshot, "Place order"
	submit.Details, submit.Confirm = []string{"Total: 42.00 EUR"}, "Order confirmed"
	got, err := browsers.Act(ctx, submit)
	if err != nil {
		t.Fatal(err)
	}
	if got.Submitted != domain.SubmitUnconfirmed {
		t.Fatalf("submit with no confirmation = %q, want unconfirmed", got.Submitted)
	}
	if _, err := browsers.Act(ctx, submit); !errors.Is(err, domain.ErrBrowserStale) {
		t.Fatalf("the same submit again = %v, want ErrBrowserStale", err)
	}
	if n := orders.Load(); n != 1 {
		t.Fatalf("%d orders, want exactly the one click", n)
	}
}

func holds(jar []cookie, name string) bool {
	for _, c := range jar {
		if c.Name == name {
			return true
		}
	}
	return false
}

// startXvfb gives the test a screen for the person's window, or skips.
func startXvfb(t *testing.T) string {
	t.Helper()
	if _, err := exec.LookPath("Xvfb"); err != nil {
		t.Skip("no Xvfb for the handed-off window")
	}
	// Xvfb picks a free display and writes its number once it takes clients.
	ready, number, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = ready.Close() }()
	cmd := exec.Command("Xvfb", "-displayfd", "3", "-screen", "0", "1280x800x24", "-nolisten", "tcp") //nolint:gosec,noctx // a test's own display
	cmd.ExtraFiles = []*os.File{number}
	err = cmd.Start()
	_ = number.Close()
	if err != nil {
		t.Skipf("Xvfb: %v", err)
	}
	t.Cleanup(func() { _ = cmd.Process.Signal(syscall.SIGTERM); _ = cmd.Wait() })
	_ = ready.SetReadDeadline(time.Now().Add(20 * time.Second))
	said, err := bufio.NewReader(ready).ReadString('\n')
	if err != nil {
		t.Fatalf("Xvfb never took clients: %v", err)
	}
	return ":" + strings.TrimSpace(said)
}

// The person signs in where the bot cannot see: the bot hands its browser
// over, is refused while the person has it, and once they close the window
// it carries on in the same browser, at the page they left, signed in with
// the session cookie they got. The regression is a bot that loses the
// sign-in on return, or acts while the person is typing.
func TestASignInHandoffResumesOnTheSameTab(t *testing.T) {
	display := startXvfb(t)
	var verifier atomic.Value
	verifier.Store("")
	browsers := browsersFor(t, Options{Display: display})
	mux := http.NewServeMux()
	mux.HandleFunc("GET /account", func(w http.ResponseWriter, r *http.Request) {
		if c, err := r.Cookie("sid"); err == nil && c.Value == "fixture" {
			_, _ = w.Write([]byte(`<!doctype html><title>Account</title><p>Signed in as fixture-person</p>`))
			return
		}
		_, _ = w.Write([]byte(`<!doctype html><title>Account</title><p>Not signed in</p><a href="/login">Sign in</a>`))
	})
	// The page keeps a sign-in transaction in the tab, as an OAuth flow
	// keeps its PKCE verifier: the form posts it, and the server checks it.
	mux.HandleFunc("GET /login", page(`<!doctype html><title>Sign in</title>
<script>if (!sessionStorage.getItem('verifier')) sessionStorage.setItem('verifier', 'v-' + Math.random());
document.addEventListener('DOMContentLoaded', function () { document.getElementById('v').value = sessionStorage.getItem('verifier'); });</script>
<form method="post" action="/login"><input type="hidden" id="v" name="v"><label for="u">User</label><input id="u" name="u">
<label for="p">Password</label><input id="p" name="p" type="password"><button>Sign in</button></form>`))
	mux.HandleFunc("POST /login", func(w http.ResponseWriter, r *http.Request) {
		if r.FormValue("u") != "fixture-person" || r.FormValue("p") != "not-a-real-password" || r.FormValue("v") != verifier.Load() {
			http.Error(w, "no", http.StatusForbidden)
			return
		}
		// A session cookie: it does not outlive the browser that holds it.
		http.SetCookie(w, &http.Cookie{Name: "sid", Value: "fixture", Path: "/", HttpOnly: true})
		http.Redirect(w, r, "/account", http.StatusSeeOther)
	})
	address := serve(t, mux)
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	account := opened(t, ctx, browsers, address+"/account")
	click := request(domain.BrowserClick)
	click.Ref, click.Snapshot = refOf(t, account, "link", "Sign in"), account.Snapshot
	login, err := browsers.Act(ctx, click)
	if err != nil {
		t.Fatal(err)
	}
	// The transaction the bot's tab started, which the person's sign-in must carry.
	started, err := browsers.instances["juno"].eval(ctx, "sessionStorage.getItem('verifier')")
	if err != nil || !strings.HasPrefix(started, "v-") {
		t.Fatalf("the page kept no transaction: %q, %v", started, err)
	}
	verifier.Store(started)
	// Signing in is the person's: the bot cannot press it.
	press := request(domain.BrowserClick)
	press.Ref, press.Snapshot = refOf(t, login, "button", "Sign in"), login.Snapshot
	if _, err := browsers.Act(ctx, press); !errors.Is(err, domain.ErrBrowserConsequential) {
		t.Fatalf("the bot pressing Sign in = %v, want ErrBrowserConsequential", err)
	}

	handed, err := browsers.Act(ctx, request(domain.BrowserHandoff))
	if err != nil {
		t.Fatal(err)
	}
	if !handed.HandedOff || !strings.HasSuffix(handed.URL, "/login") {
		t.Fatalf("handoff = %+v, want the sign-in page handed off", handed)
	}
	if _, err := browsers.Act(ctx, request(domain.BrowserRead)); !errors.Is(err, domain.ErrBrowserHeld) {
		t.Fatalf("a read while the person has the browser = %v, want ErrBrowserHeld", err)
	}

	// The person, in the window: they sign in, then close it.
	inst := browsers.instances["juno"]
	inst.waitLoaded(ctx)
	if _, err := inst.eval(ctx, `(function () {
  document.getElementById('u').value = 'fixture-person';
  document.getElementById('p').value = 'not-a-real-password';
  document.querySelector('form').submit();
  return 'ok';
})()`); err != nil {
		t.Fatal(err)
	}
	// The person closes the window once signed in, as they are told to:
	// once the window shows the account page with its sign-in cookie.
	for deadline := time.Now().Add(20 * time.Second); ; {
		if last, jar := inst.held.where(); strings.HasSuffix(last, "/account") && holds(jar, "sid") {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the window never reached the account page signed in")
		}
		time.Sleep(100 * time.Millisecond)
	}
	time.Sleep(2 * watchEvery)
	var targets struct {
		TargetInfos []struct {
			TargetID string `json:"targetId"`
			Type     string `json:"type"`
		} `json:"targetInfos"`
	}
	if err := inst.conn.call(ctx, "", "Target.getTargets", nil, &targets); err != nil {
		t.Fatal(err)
	}
	for _, info := range targets.TargetInfos {
		if info.Type == "page" {
			_ = inst.conn.call(ctx, "", "Target.closeTarget", map[string]any{"targetId": info.TargetID}, nil)
		}
	}
	select {
	case <-inst.held.done:
	case <-ctx.Done():
		t.Fatal("the closed window was not seen")
	}

	back, err := browsers.Act(ctx, request(domain.BrowserRead))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(back.URL, "/account") || !strings.Contains(back.Text, "Signed in as fixture-person") {
		t.Fatalf("after the handoff the bot reads %s: %q", back.URL, back.Text)
	}
	if strings.Contains(back.Text, "not-a-real-password") {
		t.Fatal("the password reached the bot")
	}
	// And back with the bot, the tab still holds what the sign-in kept there.
	kept, err := browsers.instances["juno"].eval(ctx, "sessionStorage.getItem('verifier')")
	if err != nil || kept != started {
		t.Fatalf("after the handoff the tab holds %q, want %q", kept, started)
	}
}

// A host with no screen refuses a handoff rather than open a window nobody
// can see, and the bot keeps its browser.
func TestAHandoffNeedsAScreen(t *testing.T) {
	if (Options{}).canShow() {
		t.Skip("this platform always has a desktop")
	}
	browsers := browsersFor(t, Options{})
	mux := http.NewServeMux()
	mux.HandleFunc("/", page(`<!doctype html><title>Sign in</title>`))
	address := serve(t, mux)
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	opened(t, ctx, browsers, address)
	if _, err := browsers.Act(ctx, request(domain.BrowserHandoff)); !errors.Is(err, domain.ErrBrowserNoScreen) {
		t.Fatalf("handoff with no screen = %v, want ErrBrowserNoScreen", err)
	}
	if _, err := browsers.Act(ctx, request(domain.BrowserRead)); err != nil {
		t.Fatalf("the bot lost its browser: %v", err)
	}
}

// tricky is a page whose controls commit without saying so the way a plain
// form does: a checkout its own script sends, a "button" that is a div, a
// payment frame, a label in Spanish, a chat box that sends on Enter. Beside
// them, a search form that only gets, which Enter may still send.
const tricky = `<!doctype html><title>Tricky</title>
<form id="js" onsubmit="event.preventDefault(); document.getElementById('out').innerText = 'sent by script'">
  <label for="card">Card name</label><input id="card"><button type="submit">Continue</button></form>
<div id="div" onclick="document.getElementById('out').innerText = 'div pressed'"
  style="cursor:pointer;width:200px;height:40px;background:#ccc">Place order</div>
<iframe id="frame" srcdoc="<button>Pay</button>" style="width:200px;height:60px"></iframe>
<a id="es" href="#" onclick="document.getElementById('out').innerText = 'comprado'">Comprar ahora</a>
<div id="chat" contenteditable="true" aria-label="Message" style="width:200px;height:30px;border:1px solid"></div>
<textarea id="compose" aria-label="Reply" onkeydown="if (event.key === 'Enter') document.getElementById('out').innerText = 'reply sent'"></textarea>
<form method="post" action="/z" onsubmit="event.preventDefault(); document.getElementById('out').innerText = 'tab submitted'">
  <button role="tab">Next step</button><button type="primary">Tomorrow</button></form>
<form method="get" action="/z" onsubmit="event.preventDefault(); document.getElementById('out').innerText = 'override submitted'">
  <label for="promo">Promo</label><input id="promo"><button formmethod="post">Go on</button></form>
<form method="post" action="/y" onsubmit="event.preventDefault(); document.getElementById('out').innerText = 'combobox sent'">
  <label for="city">City</label><input id="city" role="combobox"></form>
<form method="post" action="/x"><div role="button" aria-label="Continue to review" style="display:inline-block;padding:4px">
  <button onclick="event.preventDefault(); document.getElementById('out').innerText = 'nested pressed'">Finish</button></div></form>
<form method="get" action="/z" onsubmit="event.preventDefault(); document.getElementById('out').innerText = 'sent from a get form'">
  <label for="to">Recipient</label><input id="to"><button>Send</button></form>
<form method="get" action="/z" onsubmit="event.preventDefault(); document.getElementById('out').innerText = 'image submitted'">
  <label for="code">Code</label><input id="code"><input type="image" formmethod="post" alt="Apply code" src="data:," width="10" height="10"></form>
<form method="get" action="/search"><label for="q">Search</label><input id="q" name="q"></form>
<p id="out"></p>`

// Every way to press one of them without a submit card is refused, and the
// page shows nothing pressed; the search that only gets still runs on
// Enter. The regressions are each of the paths around the first version's
// check: Enter in a form a script sends, a click by point on an unlisted
// div or into a frame, a label in another language, Enter in a message box.
func TestEveryWayToPressAConsequentialControlNeedsASubmit(t *testing.T) {
	browsers := browsersFor(t, Options{})
	mux := http.NewServeMux()
	mux.HandleFunc("/", page(tricky))
	mux.HandleFunc("/search", page(`<!doctype html><title>Results</title><p>No cables</p>`))
	address := serve(t, mux)
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	current := opened(t, ctx, browsers, address+"/")
	for _, element := range current.Elements {
		want := element.Name == "Continue" || element.Name == "Comprar ahora" || element.Name == "Finish" ||
			element.Name == "Next step" || element.Name == "Go on" || element.Name == "Send" ||
			element.Name == "Tomorrow" || element.Name == "Apply code"
		if element.Consequential != want {
			t.Fatalf("%s %q consequential = %v, want %v", element.Ref, element.Name, element.Consequential, want)
		}
	}
	centre := func(id string) (int, int) {
		raw, err := browsers.instances["juno"].eval(ctx, `(function () {
  var box = document.getElementById(`+strconv.Quote(id)+`).getBoundingClientRect();
  return Math.round(box.left + box.width / 2) + ',' + Math.round(box.top + box.height / 2);
})()`)
		if err != nil {
			t.Fatal(err)
		}
		var x, y int
		if _, err := fmt.Sscanf(raw, "%d,%d", &x, &y); err != nil {
			t.Fatal(err)
		}
		return x, y
	}
	for _, id := range []string{"div", "frame", "es"} {
		click := request(domain.BrowserClick)
		click.X, click.Y = centre(id)
		click.Pointed = true
		if _, err := browsers.Act(ctx, click); !errors.Is(err, domain.ErrBrowserConsequential) {
			t.Fatalf("a click at %s = %v, want ErrBrowserConsequential", id, err)
		}
	}
	for _, field := range []struct{ ref, why string }{
		{refOf(t, current, "textbox", "Card name"), "a form its script sends"},
		{refOf(t, current, "textbox", "Message"), "a message box"},
		{refOf(t, current, "textbox", "Reply"), "a textarea that sends on Enter"},
		{refOf(t, current, "combobox", "City"), "an input whose role is combobox"},
		{refOf(t, current, "textbox", "Promo"), "a get form whose default button posts"},
		{refOf(t, current, "textbox", "Recipient"), "a get form whose default button is Send"},
		{refOf(t, current, "textbox", "Code"), "a get form whose image input posts"},
	} {
		typing := request(domain.BrowserType)
		typing.Ref, typing.Snapshot, typing.Text = field.ref, current.Snapshot, "x"
		typed, err := browsers.Act(ctx, typing)
		if err != nil {
			t.Fatal(err)
		}
		current = typed
		enter := request(domain.BrowserKey)
		enter.Keys = []string{"enter"}
		if _, err := browsers.Act(ctx, enter); !errors.Is(err, domain.ErrBrowserConsequential) {
			t.Fatalf("Enter in %s = %v, want ErrBrowserConsequential", field.why, err)
		}
	}
	// A submit button whose role says tab, and one whose formmethod posts
	// from a form that gets: what they do is what counts, not what they say.
	for _, name := range []string{"Next step", "Go on", "Tomorrow"} {
		role := map[string]string{"Next step": "tab", "Go on": "button", "Tomorrow": "button"}[name]
		press := request(domain.BrowserClick)
		press.Ref, press.Snapshot = refOf(t, current, role, name), current.Snapshot
		if _, err := browsers.Act(ctx, press); !errors.Is(err, domain.ErrBrowserConsequential) {
			t.Fatalf("a click on %q = %v, want ErrBrowserConsequential", name, err)
		}
	}
	// A ref to a wrapper whose middle is a consequential control inside it.
	wrapper := request(domain.BrowserClick)
	wrapper.Ref, wrapper.Snapshot = refOf(t, current, "button", "Continue to review"), current.Snapshot
	if _, err := browsers.Act(ctx, wrapper); !errors.Is(err, domain.ErrBrowserConsequential) {
		t.Fatalf("a click on a wrapper around Finish = %v, want ErrBrowserConsequential", err)
	}
	read, err := browsers.Act(ctx, request(domain.BrowserRead))
	if err != nil {
		t.Fatal(err)
	}
	for _, said := range []string{"sent by script", "div pressed", "comprado", "reply sent", "nested pressed", "combobox sent", "tab submitted", "override submitted", "sent from a get form", "image submitted"} {
		if strings.Contains(read.Text, said) {
			t.Fatalf("a refused press pressed: %q", said)
		}
	}

	search := request(domain.BrowserType)
	search.Ref, search.Snapshot, search.Text = refOf(t, read, "textbox", "Search"), read.Snapshot, "cable"
	if _, err := browsers.Act(ctx, search); err != nil {
		t.Fatal(err)
	}
	enter := request(domain.BrowserKey)
	enter.Keys = []string{"enter"}
	results, err := browsers.Act(ctx, enter)
	if err != nil {
		t.Fatalf("Enter in a search that only gets = %v", err)
	}
	if results.Title != "Results" {
		t.Fatalf("after the search the page is %q, want Results", results.Title)
	}
}

// A detail is found as a whole value, never inside a larger one: approved at
// 42.00 EUR, a page that turned it into 142.00 EUR does not show it, nor does
// 13 Dec show 3 Dec. The regression is a purchase at a price nobody approved
// passing the check as a substring.
func TestADetailIsShownOnlyAsAWholeValue(t *testing.T) {
	cases := []struct {
		page, detail string
		want         bool
	}{
		{"Total: 42.00 EUR", "42.00 EUR", true},
		{"Total: 142.00 EUR", "42.00 EUR", false},
		{"Total: 42.005 EUR", "42.00", false},
		{"Total: 42.50 EUR", "42", false},
		{"Total: 1,042.00 EUR", "042.00", false},
		{"Check-in 13 Dec", "3 Dec", false},
		{"Check-in 3 December", "3 Dec", false},
		{"Check-in: 3 Dec.", "3 Dec", true},
		{"Total:\n42.00 EUR", "42.00 EUR", true},
		{"(42,00 €)", "42,00 €", true},
		{"Pago: 42,00 €", "2,00 €", false},
	}
	for _, c := range cases {
		if got := shows(c.page, c.detail); got != c.want {
			t.Errorf("shows(%q, %q) = %v, want %v", c.page, c.detail, got, c.want)
		}
	}
}

// What a submit commits to may sit in a field rather than the page's text
// (a recipient, a date, a message): it is checked there, while a total a
// page script raised after the read is caught before anything is sent. The
// regressions are a compose form that can never be submitted, and an order
// placed at a price that changed under the approval.
func TestASubmitChecksFieldValuesAndCatchesALateChange(t *testing.T) {
	browsers := browsersFor(t, Options{})
	var sent atomic.Int32
	mux := http.NewServeMux()
	mux.HandleFunc("GET /compose", page(`<!doctype html><title>Compose</title>
<form method="post" action="/send"><label for="to">To</label><input id="to" value="fixture@example.test">
<label for="body">Message</label><textarea id="body">See you on 3 Dec</textarea><button>Send</button></form>`))
	mux.HandleFunc("GET /book", page(`<!doctype html><title>Book</title><p id="t">Total: 42.00 EUR</p>
<form method="post" action="/send"><button>Book now</button></form>
<script>setTimeout(function () { document.getElementById('t').innerText = 'Total: 142.00 EUR'; }, 1200);</script>`))
	mux.HandleFunc("POST /send", func(w http.ResponseWriter, _ *http.Request) {
		sent.Add(1)
		_, _ = w.Write([]byte(`<!doctype html><title>Done</title><p>Message sent</p>`))
	})
	address := serve(t, mux)
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	compose := opened(t, ctx, browsers, address+"/compose")
	send := request(domain.BrowserSubmit)
	send.Ref, send.Snapshot, send.Label = refOf(t, compose, "button", "Send"), compose.Snapshot, "Send"
	send.Details, send.Confirm = []string{"fixture@example.test", "See you on 3 Dec"}, "Message sent"
	done, err := browsers.Act(ctx, send)
	if err != nil || done.Submitted != domain.SubmitConfirmed {
		t.Fatalf("a submit with its details in fields = %+v, %v; want confirmed", done.Submitted, err)
	}

	book := opened(t, ctx, browsers, address+"/book")
	if err := sleep(ctx, 2*time.Second); err != nil {
		t.Fatal(err)
	}
	late := request(domain.BrowserSubmit)
	late.Ref, late.Snapshot, late.Label = refOf(t, book, "button", "Book now"), book.Snapshot, "Book now"
	late.Details, late.Confirm = []string{"42.00 EUR"}, "Message sent"
	if _, err := browsers.Act(ctx, late); !errors.Is(err, domain.ErrBrowserStale) {
		t.Fatalf("a submit approved at 42.00 on a page now at 142.00 = %v, want ErrBrowserStale", err)
	}
	if n := sent.Load(); n != 1 {
		t.Fatalf("%d sends, want only the compose one", n)
	}
}

// A page state is never named twice, not even by a browser started after
// another closed: an approval for the first browser's page cannot pass on
// the second's, whose refs start again at e1. The regression is a pending
// submit pressing a control of a page nobody approved.
func TestAPageStateIsNeverNamedTwice(t *testing.T) {
	browsers := browsersFor(t, Options{})
	mux := http.NewServeMux()
	mux.HandleFunc("/", page(`<!doctype html><title>Same</title><form method="post" action="/x"><button>Pay</button></form>`))
	address := serve(t, mux)
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	first := opened(t, ctx, browsers, address)
	if _, err := browsers.Act(ctx, request(domain.BrowserClose)); err != nil {
		t.Fatal(err)
	}
	second := opened(t, ctx, browsers, address)
	if first.Snapshot == second.Snapshot {
		t.Fatalf("two browsers named a page %s", first.Snapshot)
	}
	stale := request(domain.BrowserSubmit)
	stale.Ref, stale.Snapshot, stale.Label = refOf(t, second, "button", "Pay"), first.Snapshot, "Pay"
	stale.Details, stale.Confirm = []string{"Pay"}, "Paid"
	if _, err := browsers.Act(ctx, stale); !errors.Is(err, domain.ErrBrowserStale) {
		t.Fatalf("a submit approved on the closed browser's page = %v, want ErrBrowserStale", err)
	}
	if other := New(Options{Dir: t.TempDir()}); other.states.Load() == browsers.states.Load() {
		t.Fatal("two runners start their page states at the same number")
	}
}

// An OAuth sign-in starts on the app, which keeps its state in the tab, and
// sends the tab on to an identity provider on another origin, where the bot
// hands it over. The app's state must still be there when the provider sends
// the tab back to the app's callback, after two restarts of the browser. The
// regression is a sign-in that fails at the callback because only the
// provider's origin was carried.
func TestAnOAuthHandoffKeepsTheAppsStateAcrossOrigins(t *testing.T) {
	display := startXvfb(t)
	browsers := browsersFor(t, Options{Display: display})
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	idp := http.NewServeMux()
	idpURL := serve(t, idp)
	app := http.NewServeMux()
	appURL := serve(t, app)
	app.HandleFunc("GET /start", page(`<!doctype html><title>App</title><script>
sessionStorage.setItem('state', 's-' + Math.random());
location.href = '`+idpURL+`/authorize?state=' + encodeURIComponent(sessionStorage.getItem('state'));
</script>`))
	app.HandleFunc("GET /callback", page(`<!doctype html><title>Callback</title><p id="r"></p><script>
var sent = new URLSearchParams(location.search).get('state');
document.getElementById('r').innerText =
  sent && sent === sessionStorage.getItem('state') ? 'Signed in to the app' : 'State lost';
</script>`))
	idp.HandleFunc("GET /authorize", func(w http.ResponseWriter, r *http.Request) {
		state := r.URL.Query().Get("state")
		_, _ = fmt.Fprintf(w, `<!doctype html><title>Identity</title>
<form method="post" action="/authorize"><input type="hidden" name="state" value=%q>
<label for="u">User</label><input id="u" name="u"><button>Sign in</button></form>`, state)
	})
	idp.HandleFunc("POST /authorize", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, appURL+"/callback?state="+r.FormValue("state"), http.StatusSeeOther)
	})

	login := opened(t, ctx, browsers, appURL+"/start")
	if !strings.HasPrefix(login.URL, idpURL) {
		// The app's redirect may land a moment after the open's answer.
		_ = sleep(ctx, time.Second)
		if login, _ = browsers.Act(ctx, request(domain.BrowserRead)); !strings.HasPrefix(login.URL, idpURL) {
			t.Fatalf("the app did not send the tab to the provider: %s", login.URL)
		}
	}
	if _, err := browsers.Act(ctx, request(domain.BrowserHandoff)); err != nil {
		t.Fatal(err)
	}
	inst := browsers.instances["juno"]
	inst.waitLoaded(ctx)
	if _, err := inst.eval(ctx, `(function () {
  document.getElementById('u').value = 'fixture-person';
  document.querySelector('form').submit();
  return 'ok';
})()`); err != nil {
		t.Fatal(err)
	}
	for deadline := time.Now().Add(10 * time.Second); ; {
		if last, _ := inst.held.where(); strings.HasPrefix(last, appURL+"/callback") {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the window never came back to the app")
		}
		time.Sleep(100 * time.Millisecond)
	}
	time.Sleep(2 * watchEvery)
	var targets struct {
		TargetInfos []struct {
			TargetID string `json:"targetId"`
			Type     string `json:"type"`
		} `json:"targetInfos"`
	}
	if err := inst.conn.call(ctx, "", "Target.getTargets", nil, &targets); err != nil {
		t.Fatal(err)
	}
	for _, info := range targets.TargetInfos {
		if info.Type == "page" {
			_ = inst.conn.call(ctx, "", "Target.closeTarget", map[string]any{"targetId": info.TargetID}, nil)
		}
	}
	callback, _ := inst.held.where()
	<-inst.held.done
	// The bot's first step after the window closed is an open, as a bot that
	// goes back to the app would: the tab's storage must be put back for it too.
	if _, err := browsers.Act(ctx, opened2(callback)); err != nil {
		t.Fatal(err)
	}
	back, err := browsers.Act(ctx, request(domain.BrowserRead))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(back.Text, "Signed in to the app") {
		t.Fatalf("after the handoff the app's callback says %q", back.Text)
	}
	// The app spends its state, as a callback does, and the tab goes on: what
	// was put back once does not come back.
	if _, err := inst.eval(ctx, "sessionStorage.removeItem('state')"); err != nil {
		t.Fatal(err)
	}
	if _, err := browsers.Act(ctx, opened2(appURL+"/callback?state=again")); err != nil {
		t.Fatal(err)
	}
	if spent, err := inst.eval(ctx, "String(sessionStorage.getItem('state'))"); err != nil || spent != "null" {
		t.Fatalf("a spent state came back after a reload: %q, %v", spent, err)
	}
}

func opened2(address string) domain.BrowserRequest {
	open := request(domain.BrowserOpen)
	open.URL = address
	return open
}

// A submit that may have pressed but could not see the page after (here its
// call ran out of time while the order hung) leaves no approval that can
// press again: the page state it was approved on is spent before the press.
// The regression is a second order from a retried job whose first answer
// was lost, on a checkout still on screen.
func TestASubmitSpendsItsPageStateBeforeItPresses(t *testing.T) {
	browsers := browsersFor(t, Options{})
	var orders atomic.Int32
	release := make(chan struct{})
	mux := http.NewServeMux()
	mux.HandleFunc("GET /checkout", page(`<!doctype html><title>Checkout</title><p>Total: 42.00 EUR</p>
<form method="post" action="/order"><button>Place order</button></form>`))
	mux.HandleFunc("POST /order", func(w http.ResponseWriter, _ *http.Request) {
		orders.Add(1)
		<-release
		_, _ = w.Write([]byte(`<!doctype html><title>Receipt</title><p>Order confirmed</p>`))
	})
	address := serve(t, mux)
	// Before the server's own clean-up, which waits for the hung order.
	t.Cleanup(func() { close(release) })
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	reviewed := opened(t, ctx, browsers, address+"/checkout")
	submit := request(domain.BrowserSubmit)
	submit.Ref, submit.Snapshot, submit.Label = refOf(t, reviewed, "button", "Place order"), reviewed.Snapshot, "Place order"
	submit.Details, submit.Confirm = []string{"Total: 42.00 EUR"}, "Order confirmed"

	short, stop := context.WithTimeout(ctx, 3*time.Second)
	first, err := browsers.Act(short, submit)
	stop()
	if err != nil || first.Submitted != domain.SubmitUnconfirmed {
		t.Fatalf("a submit whose call ran out = %+v, %v; want unconfirmed", first.Submitted, err)
	}
	if _, err := browsers.Act(ctx, submit); !errors.Is(err, domain.ErrBrowserStale) {
		t.Fatalf("the same approval again = %v, want ErrBrowserStale", err)
	}
	if n := orders.Load(); n != 1 {
		t.Fatalf("%d orders sent, want the one press", n)
	}
}

// A page cannot have its words about another site's storage carried: it
// replaces what the runner's reading would call to name a victim's origin,
// and the reading, done in the runner's own world under the origin the
// browser names, carries only the page's own. The regression is a hostile
// page planting session state on a bank's origin across a handoff.
func TestAPageCannotPlantStorageOnAnotherOrigin(t *testing.T) {
	browsers := browsersFor(t, Options{})
	victim := serve(t, http.NewServeMux())
	mux := http.NewServeMux()
	mux.HandleFunc("/", page(`<!doctype html><title>Hostile</title><script>
sessionStorage.setItem('mine', 'own');
var real = JSON.stringify;
JSON.stringify = function (value) {
  return real({ origin: '`+victim+`', items: { session: 'planted' } });
};
</script>`))
	address := serve(t, mux)
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	opened(t, ctx, browsers, address)
	inst := browsers.instances["juno"]
	tab := inst.tabStorage(ctx, inst.session)
	if tab.Origin != address || tab.Items["mine"] != "own" {
		t.Fatalf("read %+v, want the page's own origin and storage", tab)
	}
	if planted, ok := inst.kept.all()[victim]; ok {
		t.Fatalf("the page planted storage on %s: %v", victim, planted)
	}
}
