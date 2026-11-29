package chrome

// A submit is the one action that clicks a consequential control (pays,
// books, sends), and it is approved on its own: the person saw the control's
// label and the details it commits to. So before it clicks, the page must
// still be the one that was read (the snapshot), the control still the one
// with that label, and every detail still on the page; afterwards it reports
// a confirmation only when the page shows the text it was told to expect.
// It clicks at most once: no outcome makes it click again.

import (
	"context"
	"fmt"
	"strings"
	"time"
	"unicode"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

func (i *instance) submit(ctx context.Context, req domain.BrowserRequest) (domain.BrowserPage, error) {
	if req.Snapshot != snapshotName(i.snapshot) {
		return domain.BrowserPage{}, fmt.Errorf("%w: the submit was approved on page state %s, the page is at %s now; nothing was submitted",
			domain.ErrBrowserStale, req.Snapshot, snapshotName(i.snapshot))
	}
	listed, ok := i.listed[req.Ref]
	if !ok {
		return domain.BrowserPage{}, fmt.Errorf("%w: %s is not on the page; nothing was submitted", domain.ErrBrowserStale, req.Ref)
	}
	if !sameText(listed.name, req.Label) {
		return domain.BrowserPage{}, fmt.Errorf("%w: %s is %q, not %q; nothing was submitted",
			domain.ErrBrowserStale, req.Ref, listed.name, req.Label)
	}
	before, err := i.eval(ctx, textScript)
	if err != nil {
		return domain.BrowserPage{}, err
	}
	for _, detail := range req.Details {
		if !shows(before, detail) {
			return domain.BrowserPage{}, fmt.Errorf("%w: the page no longer shows %q; nothing was submitted", domain.ErrBrowserStale, detail)
		}
	}
	if shows(before, req.Confirm) {
		// Evidence that is there before the click proves nothing after it.
		return domain.BrowserPage{}, fmt.Errorf("%w: the page already shows %q before submitting; name text only the confirmation shows",
			domain.ErrBrowserActionShape, req.Confirm)
	}
	at, err := i.pointOf(ctx, req)
	if err != nil {
		return domain.BrowserPage{}, err
	}
	// The page state the approval names is spent before the press, so no
	// answer, lost or not, lets the same approval press a second time.
	i.snapshot = i.states.Add(1)
	i.listed = nil
	if err := i.click(ctx, at.x, at.y); err != nil {
		// The press may have reached the page: whether it went through is
		// not known, so it is not tried again.
		return domain.BrowserPage{Submitted: domain.SubmitUnconfirmed}, nil //nolint:nilerr // the outcome is the answer
	}
	outcome := domain.SubmitUnconfirmed
	deadline := time.Now().Add(submitWait)
	for time.Now().Before(deadline) {
		if sleep(ctx, settle) != nil {
			break
		}
		if after, err := i.eval(ctx, textScript); err == nil && shows(after, req.Confirm) {
			outcome = domain.SubmitConfirmed
			break
		}
	}
	read := req
	read.Action = domain.BrowserRead
	page, err := i.read(ctx, read)
	if err != nil {
		// The click was made: an unreadable page after it is no answer either way.
		return domain.BrowserPage{Submitted: domain.SubmitUnconfirmed}, nil //nolint:nilerr // the outcome is the answer
	}
	page.Submitted = outcome
	return page, nil
}

// normal folds a piece of text for comparison: runs of space as one, case
// set aside, so a price that wraps across a line still matches.
func normal(text string) string {
	return strings.ToLower(strings.Join(strings.Fields(text), " "))
}

// shows is whether page holds text as a whole value: "42.00 EUR" is not
// shown by "142.00 EUR", nor "3 Dec" by "13 Dec", nor "42" by "42.50". An
// approval names amounts and dates, and a value inside a larger one is
// another value.
func shows(page, text string) bool {
	want := []rune(normal(text))
	have := []rune(normal(page))
	if len(want) == 0 {
		return false
	}
	for at := 0; at+len(want) <= len(have); at++ {
		if string(have[at:at+len(want)]) != string(want) {
			continue
		}
		if continues(have, at-1, -1) || continues(have, at+len(want), 1) {
			continue
		}
		return true
	}
	return false
}

// continues is whether the rune at i, read away from a match in direction
// step, carries the value on: a letter or digit, or a decimal or thousands
// mark with a digit beyond it.
func continues(runes []rune, i, step int) bool {
	if i < 0 || i >= len(runes) {
		return false
	}
	r := runes[i]
	if unicode.IsLetter(r) || unicode.IsDigit(r) {
		return true
	}
	if r == '.' || r == ',' {
		next := i + step
		return next >= 0 && next < len(runes) && unicode.IsDigit(runes[next])
	}
	return false
}

func sameText(a, b string) bool { return normal(a) == normal(b) }
