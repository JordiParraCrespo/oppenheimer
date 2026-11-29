package domain

import (
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// BrowserPolicy is whether this host lets bots drive a browser of their own
// on it (`browser.act`, product/design/bots/bots.md §4.2). Like ComputerPolicy it is the host's own
// setting, in a file `runner browser` writes, or a bot when the person asked
// it to (`host.settings.set`): a browser here reaches whatever this machine reaches, its local network included.
type BrowserPolicy struct {
	Enabled bool `json:"enabled"`
}

// BrowserAction is what one `browser.act` does before the page is read.
type BrowserAction string

// The actions, as the protocol names them.
const (
	BrowserOpen       BrowserAction = "open"
	BrowserRead       BrowserAction = "read"
	BrowserScreenshot BrowserAction = "screenshot"
	BrowserClick      BrowserAction = "click"
	BrowserType       BrowserAction = "type"
	BrowserKey        BrowserAction = "key"
	BrowserScroll     BrowserAction = "scroll"
	BrowserBack       BrowserAction = "back"
	BrowserWait       BrowserAction = "wait"
	BrowserClose      BrowserAction = "close"
	// BrowserHandoff gives the browser to the person on the host to sign in.
	BrowserHandoff BrowserAction = "handoff"
	// BrowserSubmit clicks a consequential control, once, after checking the
	// page still shows what was approved.
	BrowserSubmit BrowserAction = "submit"
)

// The outcomes of a submit.
const (
	SubmitConfirmed   = "confirmed"
	SubmitUnconfirmed = "unconfirmed"
)

// The most details a submit names, and the longest of each, as the link's
// browserActSchema states them.
const (
	SubmitDetailsMax = 8
	SubmitTextMax    = 200
)

// BrowserRequest is one action on the browser Browser names.
type BrowserRequest struct {
	// Browser is whose browser: one per bot, each with a profile of its own.
	Browser string
	Action  BrowserAction
	URL     string
	// Ref names an element of the last page answered; X and Y a point of its
	// picture, used when Ref is empty and Pointed is set.
	Ref     string
	X, Y    int
	Pointed bool
	ScrollY int
	Text    string
	Keys    []string
	Wait    time.Duration
	// Snapshot names the page state Ref was read from; a ref from another
	// one is refused.
	Snapshot string
	// Label, Details and Confirm are a submit's: the control's name as it
	// was approved, the text the page must still show, and the text that
	// confirms it went through.
	Label   string
	Details []string
	Confirm string
	// Picture asks for a JPEG of the page with the answer, at most
	// PictureMaxBytes.
	Picture         bool
	PictureMaxBytes int
	// Limits on what the answer lists and quotes.
	MaxElements  int
	MaxTextBytes int
}

// BrowserElement is one thing on the page a bot can act on.
type BrowserElement struct {
	Ref   string
	Role  string
	Name  string
	Value string
	// Consequential is a control that submits something (pays, books,
	// sends): only a submit clicks it.
	Consequential bool
}

// BrowserPage is the page after an action.
type BrowserPage struct {
	URL           string
	Title         string
	Elements      []BrowserElement
	MoreElements  bool
	Text          string
	TextTruncated bool
	// JPEG is the page's picture when the request asked for one.
	JPEG []byte
	// Closed is set, alone, after BrowserClose.
	Closed bool
	// Snapshot names this page state: the refs listed are good for it only.
	Snapshot string
	// HandedOff is set after BrowserHandoff: the person has the browser.
	HandedOff bool
	// Submitted is a submit's outcome, SubmitConfirmed or SubmitUnconfirmed.
	Submitted string
}

// The reasons an action is refused, or a browser cannot be used.
var (
	ErrBrowserActionUnknown = errors.New("unknown action")
	ErrBrowserActionShape   = errors.New("the action does not fit")
	// ErrBrowserRef is a ref the page no longer has: it changed since the
	// answer that listed it.
	ErrBrowserRef = errors.New("no such element on the page now")
	// ErrBrowserNotOpen is an action on a browser that has no page yet.
	ErrBrowserNotOpen = errors.New("the browser has no page open")
	// ErrNoBrowser is a host with no Chrome or Chromium the runner can start.
	ErrNoBrowser = errors.New("no browser to start")
	// ErrBrowserStale is a ref from another page state, a control that is
	// not the one listed under it any more, or a page that no longer shows
	// what a submit was approved with. Nothing was done.
	ErrBrowserStale = errors.New("the page changed since it was read")
	// ErrBrowserConsequential is a click or key that would submit a
	// consequential control outside a submit.
	ErrBrowserConsequential = errors.New("that would submit something consequential")
	// ErrBrowserHeld is an action while the person has the browser.
	ErrBrowserHeld = errors.New("the person on the host has the browser")
	// ErrBrowserNoScreen is a handoff where no window can be shown.
	ErrBrowserNoScreen = errors.New("no screen to show the browser on")
)

var (
	browserIDPattern  = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,63}$`)
	browserRefPattern = regexp.MustCompile(`^e[1-9][0-9]{0,3}$`)
	// BrowserSnapshotPattern is a page state's name, as the link's schema states it.
	BrowserSnapshotPattern = regexp.MustCompile(`^p[1-9][0-9]{0,8}$`)
)

// Validate checks the request: the action is known, it has what it needs,
// and an address is one a bot may open.
func (r BrowserRequest) Validate() error {
	if !browserIDPattern.MatchString(r.Browser) {
		return fmt.Errorf("%w: %q does not name a browser", ErrBrowserActionShape, r.Browser)
	}
	if r.Ref != "" && !browserRefPattern.MatchString(r.Ref) {
		return fmt.Errorf("%w: %q is not a ref", ErrBrowserActionShape, r.Ref)
	}
	if r.Snapshot != "" && !BrowserSnapshotPattern.MatchString(r.Snapshot) {
		return fmt.Errorf("%w: %q is not a snapshot", ErrBrowserActionShape, r.Snapshot)
	}
	switch r.Action {
	case BrowserRead, BrowserScreenshot, BrowserBack, BrowserWait, BrowserClose, BrowserHandoff:
		return nil
	case BrowserSubmit:
		return r.validSubmit()
	case BrowserOpen:
		return validBrowserURL(r.URL)
	case BrowserClick:
		if r.Ref == "" && !r.Pointed {
			return fmt.Errorf("%w: click needs a ref, or x and y", ErrBrowserActionShape)
		}
		return nil
	case BrowserType:
		if r.Text == "" {
			return fmt.Errorf("%w: type needs text", ErrBrowserActionShape)
		}
		return nil
	case BrowserKey:
		if len(r.Keys) == 0 {
			return fmt.Errorf("%w: key needs keys", ErrBrowserActionShape)
		}
		for _, key := range r.Keys {
			if _, err := ParseKeyPress(key); err != nil {
				return err
			}
		}
		return nil
	case BrowserScroll:
		if r.ScrollY == 0 {
			return fmt.Errorf("%w: scroll needs scrollY", ErrBrowserActionShape)
		}
		return nil
	}
	return fmt.Errorf("%w %q", ErrBrowserActionUnknown, r.Action)
}

// validSubmit holds a submit to what makes it checkable: the control by ref
// and snapshot, its label, at least one detail the page must still show, and
// the text that confirms it.
func (r BrowserRequest) validSubmit() error {
	if r.Ref == "" || r.Snapshot == "" {
		return fmt.Errorf("%w: submit needs a ref and the snapshot it was read from", ErrBrowserActionShape)
	}
	if r.Label == "" || r.Confirm == "" || len(r.Details) == 0 {
		return fmt.Errorf("%w: submit needs label, details and confirm", ErrBrowserActionShape)
	}
	if len(r.Details) > SubmitDetailsMax {
		return fmt.Errorf("%w: at most %d details", ErrBrowserActionShape, SubmitDetailsMax)
	}
	for _, text := range append([]string{r.Label, r.Confirm}, r.Details...) {
		if strings.TrimSpace(text) == "" || len([]rune(text)) > SubmitTextMax {
			return fmt.Errorf("%w: a label, detail or confirmation is empty or longer than %d", ErrBrowserActionShape, SubmitTextMax)
		}
	}
	return nil
}

// validBrowserURL lets a bot open web pages only: never a file on the host,
// the browser's own pages, or a script.
func validBrowserURL(raw string) error {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" {
		return fmt.Errorf("%w: %q is not a web address", ErrBrowserActionShape, raw)
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return fmt.Errorf("%w: only http and https addresses open, not %q", ErrBrowserActionShape, parsed.Scheme)
	}
	return nil
}
