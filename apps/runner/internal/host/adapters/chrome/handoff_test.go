package chrome

import (
	"bufio"
	"encoding/json"
	"io"
	"testing"
	"time"
)

// scriptedBrowser answers each command with what answer gives for its method,
// and quits, ending the connection, at the first one it gives "" for.
func scriptedBrowser(t *testing.T, answer func(method string) string) *cdp {
	t.Helper()
	commandsOut, commandsIn := io.Pipe()
	answersOut, answersIn := io.Pipe()
	conn := newCDP(commandsIn, answersOut, nil)
	t.Cleanup(conn.close)
	go func() {
		defer func() { _ = answersIn.Close() }()
		reader := bufio.NewReader(commandsOut)
		for {
			raw, err := readMessage(reader)
			if err != nil {
				return
			}
			var frame cdpFrame
			if json.Unmarshal(raw, &frame) != nil {
				return
			}
			result := answer(frame.Method)
			if result == "" {
				return
			}
			reply, err := json.Marshal(cdpFrame{ID: frame.ID, Result: json.RawMessage(result)})
			if err != nil {
				return
			}
			if _, err := answersIn.Write(append(reply, 0)); err != nil {
				return
			}
		}
	}()
	return conn
}

// watched is what the runner holds of a window once it has closed.
func watched(t *testing.T, conn *cdp, held *handoff) (string, []cookie) {
	t.Helper()
	held.done, held.kept = make(chan struct{}), &keptTabs{}
	go watch(conn, "page", held)
	select {
	case <-held.done:
	case <-time.After(10 * time.Second):
		t.Fatal("the closed window was not seen")
	}
	return held.where()
}

const (
	accountPage = "http://127.0.0.1/account"
	onAccount   = `{"targetInfos":[{"type":"page","url":"` + accountPage + `"}]}`
	noPage      = `{"targetInfos":[]}`
)

// The person signs in and closes the window. The browser drops its session
// cookies while it still answers, so a look that lands in that moment reads
// an empty jar: it must not replace the cookies the window was signed in
// with. The regression is a bot that comes back signed out.
func TestAWindowClosingUnderALookKeepsItsSignIn(t *testing.T) {
	for name, after := range map[string]string{"the page is gone": noPage, "the browser is gone": ""} {
		t.Run(name, func(t *testing.T) {
			looks := 0
			conn := scriptedBrowser(t, func(method string) string {
				switch method {
				case "Target.getTargets":
					if looks++; looks == 1 {
						return onAccount
					}
					return after
				case "Storage.getCookies":
					return `{"cookies":[]}`
				}
				return `{}`
			})
			at, jar := watched(t, conn, &handoff{last: accountPage, jar: []cookie{{Name: "sid", Session: true}}})
			if at != accountPage || !holds(jar, "sid") {
				t.Fatalf("the window left %s with %v, want the account page with its sign-in cookie", at, jar)
			}
		})
	}
}

// A page showing an alert answers nothing until the person dismisses it, and
// they may close the window instead. The cookies come from the browser, not
// the page, so they are kept before the page is asked anything. The
// regression is a look that waits on the page first and loses the sign-in.
func TestAPageThatDoesNotAnswerKeepsItsSignIn(t *testing.T) {
	conn := scriptedBrowser(t, func(method string) string {
		switch method {
		case "Target.getTargets":
			return onAccount
		case "Storage.getCookies":
			return `{"cookies":[{"name":"sid","session":true}]}`
		}
		return ""
	})
	at, jar := watched(t, conn, &handoff{last: "http://127.0.0.1/login"})
	if at != accountPage || !holds(jar, "sid") {
		t.Fatalf("the window left %s with %v, want the account page with its sign-in cookie", at, jar)
	}
}
