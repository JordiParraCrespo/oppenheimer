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

func shows(page, text string) bool {
	want := normal(text)
	return want != "" && strings.Contains(normal(page), want)
}

func sameText(a, b string) bool { return normal(a) == normal(b) }
