package chrome

import (
	"bufio"
	"encoding/json"
	"io"
	"testing"
	"time"
)

// closingBrowser answers the watcher's questions as a browser does whose last
// window is closed between two of them: the page is still listed at first, the
// session cookies are already gone, and the page is listed no more. It ends
// the connection where last says so, as a browser that has quit.
func closingBrowser(t *testing.T, address string, last func(asked int) bool) *cdp {
	t.Helper()
	commandsOut, commandsIn := io.Pipe()
	answersOut, answersIn := io.Pipe()
	conn := newCDP(commandsIn, answersOut, nil)
	t.Cleanup(conn.close)
	go func() {
		defer func() { _ = answersIn.Close() }()
		reader := bufio.NewReader(commandsOut)
		asked := 0
		for {
			raw, err := readMessage(reader)
			if err != nil {
				return
			}
			var frame cdpFrame
			if json.Unmarshal(raw, &frame) != nil {
				return
			}
			result := `{}`
			switch frame.Method {
			case "Target.getTargets":
				asked++
				if last(asked) {
					return
				}
				result = `{"targetInfos":[]}`
				if asked == 1 {
					result = `{"targetInfos":[{"type":"page","url":"` + address + `"}]}`
				}
			case "Storage.getCookies":
				result = `{"cookies":[]}`
			}
			answer, err := json.Marshal(cdpFrame{ID: frame.ID, Result: json.RawMessage(result)})
			if err != nil {
				return
			}
			if _, err := answersIn.Write(append(answer, 0)); err != nil {
				return
			}
		}
	}()
	return conn
}

// The person signs in and closes the window. The browser drops its session
// cookies while it still answers, so a look that lands in that moment reads
// an empty jar: it must not replace the cookies the window was signed in
// with. The regression is a bot that comes back signed out.
func TestAWindowClosingUnderALookKeepsItsSignIn(t *testing.T) {
	const address = "http://127.0.0.1/account"
	for name, last := range map[string]func(int) bool{
		"the page is gone":    func(int) bool { return false },
		"the browser is gone": func(asked int) bool { return asked == 2 },
	} {
		t.Run(name, func(t *testing.T) {
			held := &handoff{
				done: make(chan struct{}), last: address, kept: &keptTabs{},
				jar: []cookie{{Name: "sid", Value: "fixture", Session: true}},
			}
			go watch(closingBrowser(t, address, last), "page", held)
			select {
			case <-held.done:
			case <-time.After(10 * time.Second):
				t.Fatal("the closed window was not seen")
			}
			if at, jar := held.where(); at != address || !holds(jar, "sid") {
				t.Fatalf("the window left %s with %v, want the account page with its sign-in cookie", at, jar)
			}
		})
	}
}
