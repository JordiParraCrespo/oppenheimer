package chrome

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/wiretext"
)

// act does the action, lets the page settle, and reads it.
func (i *instance) act(ctx context.Context, req domain.BrowserRequest) (domain.BrowserPage, error) {
	changes := true
	switch req.Action {
	case domain.BrowserOpen:
		var navigated struct {
			ErrorText string `json:"errorText"`
		}
		if err := i.call(ctx, "Page.navigate", map[string]any{"url": req.URL}, &navigated); err != nil {
			return domain.BrowserPage{}, err
		}
		if navigated.ErrorText != "" {
			return domain.BrowserPage{}, fmt.Errorf("%s did not open: %s", req.URL, navigated.ErrorText)
		}
	case domain.BrowserRead, domain.BrowserScreenshot:
		changes = false
	case domain.BrowserWait:
		if err := sleep(ctx, req.Wait); err != nil {
			return domain.BrowserPage{}, err
		}
		changes = false
	case domain.BrowserBack:
		if _, err := i.eval(ctx, "history.back()"); err != nil {
			return domain.BrowserPage{}, err
		}
	case domain.BrowserClick:
		x, y := req.X, req.Y
		if req.Ref != "" {
			point, err := i.pointOf(ctx, req)
			if err != nil {
				return domain.BrowserPage{}, err
			}
			x, y = point.x, point.y
		}
		if err := i.refuseCommitting(ctx, req, x, y, ""); err != nil {
			return domain.BrowserPage{}, err
		}
		if err := i.click(ctx, x, y); err != nil {
			return domain.BrowserPage{}, err
		}
	case domain.BrowserType:
		if req.Ref != "" {
			point, err := i.pointOf(ctx, req)
			if err != nil {
				return domain.BrowserPage{}, err
			}
			if err := i.refuseCommitting(ctx, req, point.x, point.y, ""); err != nil {
				return domain.BrowserPage{}, err
			}
			if err := i.click(ctx, point.x, point.y); err != nil {
				return domain.BrowserPage{}, err
			}
			if _, err := i.eval(ctx, clearScript+"("+strconv.Quote(req.Ref)+")"); err != nil {
				return domain.BrowserPage{}, err
			}
		}
		if err := i.call(ctx, "Input.insertText", map[string]any{"text": req.Text}, nil); err != nil {
			return domain.BrowserPage{}, err
		}
	case domain.BrowserKey:
		for _, key := range req.Keys {
			press, err := domain.ParseKeyPress(key)
			if err != nil {
				return domain.BrowserPage{}, err
			}
			event := keyEventOf(press)
			if err := i.refuseCommitting(ctx, req, 0, 0, event.Key); err != nil {
				return domain.BrowserPage{}, err
			}
			if err := i.press(ctx, event); err != nil {
				return domain.BrowserPage{}, err
			}
		}
	case domain.BrowserSubmit:
		return i.submit(ctx, req)
	case domain.BrowserScroll:
		if err := i.call(ctx, "Input.dispatchMouseEvent", map[string]any{
			"type": "mouseWheel", "x": viewportWidth / 2, "y": viewportHeight / 2,
			"deltaX": 0, "deltaY": req.ScrollY * 100,
		}, nil); err != nil {
			return domain.BrowserPage{}, err
		}
	default:
		return domain.BrowserPage{}, fmt.Errorf("%w %q", domain.ErrBrowserActionUnknown, req.Action)
	}
	if changes {
		if err := sleep(ctx, settle); err != nil {
			return domain.BrowserPage{}, err
		}
		i.waitLoaded(ctx)
	}
	return i.read(ctx, req)
}

// point is where a ref's control is, and whether it submits something
// consequential.
type point struct {
	x, y int
}

// pointOf finds the control req.Ref names, refusing a ref from another page
// state than the last one answered, a ref the page no longer has, a control
// that is no longer the one listed under it (a replacement inherits no
// ref, and one that kept it but changed says something else now), and one
// something else covers, where the click would land on that instead.
func (i *instance) pointOf(ctx context.Context, req domain.BrowserRequest) (point, error) {
	// Refs are numbered by position, so a ref without its page state could
	// name another control on a later page: it is refused, not guessed.
	if req.Snapshot == "" {
		return point{}, fmt.Errorf("%w: give the page state %s was read from as snapshot (the page is at %s)",
			domain.ErrBrowserStale, req.Ref, snapshotName(i.snapshot))
	}
	if req.Snapshot != snapshotName(i.snapshot) {
		return point{}, fmt.Errorf("%w: %s is from page state %s, the page is at %s now (read it again)",
			domain.ErrBrowserStale, req.Ref, req.Snapshot, snapshotName(i.snapshot))
	}
	listed, ok := i.listed[req.Ref]
	if !ok {
		return point{}, fmt.Errorf("%w: %s (read the page again for its refs)", domain.ErrBrowserRef, req.Ref)
	}
	raw, err := i.eval(ctx, pointScript+"("+strconv.Quote(req.Ref)+","+strconv.Quote(listed.role)+","+strconv.Quote(listed.name)+")")
	if err != nil {
		return point{}, err
	}
	var found struct {
		X, Y    int
		Missing bool
		Covered bool
		Changed string
	}
	if json.Unmarshal([]byte(raw), &found) != nil {
		return point{}, errors.New("the page could not be read")
	}
	switch {
	case found.Missing:
		return point{}, fmt.Errorf("%w: %s is gone from the page (read it again)", domain.ErrBrowserStale, req.Ref)
	case found.Changed != "":
		return point{}, fmt.Errorf("%w: %s was %s %q and is %s now (read it again)",
			domain.ErrBrowserStale, req.Ref, listed.role, listed.name, wiretext.Fit(found.Changed, nameMax))
	case found.Covered:
		return point{}, fmt.Errorf("%w: something covers %s now (read it again)", domain.ErrBrowserStale, req.Ref)
	}
	return point{x: found.X, y: found.Y}, nil
}

// refuseCommitting is the one place an action that presses or types is
// refused for committing something (`BROWSER_006`): a control by its ref
// (as listed, or as it is now), what lies under a point, or a key that
// submits where the focus is. Only a submit, approved on its own, does that.
func (i *instance) refuseCommitting(ctx context.Context, req domain.BrowserRequest, x, y int, key string) error {
	var kind, a, b, what string
	switch {
	case key != "":
		if key != "Enter" && key != " " {
			return nil
		}
		kind, a, what = "key", map[bool]string{true: "enter", false: "space"}[key == "Enter"], key+" here"
	case req.Ref != "":
		if i.listed[req.Ref].consequential {
			return fmt.Errorf("%w: %s submits; use submit, which asks the person", domain.ErrBrowserConsequential, req.Ref)
		}
		// The press lands where the point is, which may be a control inside
		// the one the ref names: what lies there is checked as well.
		if err := i.refuseCommitting(ctx, domain.BrowserRequest{}, x, y, ""); err != nil {
			return err
		}
		kind, a, what = "ref", req.Ref, req.Ref
	default:
		kind, a, b = "point", strconv.Itoa(x), strconv.Itoa(y)
		what = fmt.Sprintf("the control at (%d, %d)", x, y)
	}
	args := strconv.Quote(kind) + "," + jsArg(a) + "," + jsArg(b)
	commits, err := i.eval(ctx, commitsScript+"("+args+")")
	if err != nil {
		return err
	}
	if commits == "true" {
		return fmt.Errorf("%w: %s would submit; use submit on the control's ref, which asks the person", domain.ErrBrowserConsequential, what)
	}
	return nil
}

// jsArg is a number as itself and anything else as a string.
func jsArg(value string) string {
	if _, err := strconv.Atoi(value); err == nil {
		return value
	}
	return strconv.Quote(value)
}

func (i *instance) click(ctx context.Context, x, y int) error {
	for _, kind := range []string{"mouseMoved", "mousePressed", "mouseReleased"} {
		params := map[string]any{"type": kind, "x": x, "y": y}
		if kind != "mouseMoved" {
			params["button"], params["clickCount"] = "left", 1
		}
		if err := i.call(ctx, "Input.dispatchMouseEvent", params, nil); err != nil {
			return err
		}
	}
	return nil
}

func (i *instance) press(ctx context.Context, event keyEvent) error {
	down := map[string]any{
		"type": "rawKeyDown", "key": event.Key, "code": event.Code,
		"windowsVirtualKeyCode": event.VirtualKC, "modifiers": event.Modifiers,
	}
	if event.Text != "" {
		down["type"], down["text"] = "keyDown", event.Text
	}
	if err := i.call(ctx, "Input.dispatchKeyEvent", down, nil); err != nil {
		return err
	}
	return i.call(ctx, "Input.dispatchKeyEvent", map[string]any{
		"type": "keyUp", "key": event.Key, "code": event.Code,
		"windowsVirtualKeyCode": event.VirtualKC, "modifiers": event.Modifiers,
	}, nil)
}

// waitLoaded waits for the page to finish loading, as far as loadTimeout: a
// page that never finishes is read as it is.
func (i *instance) waitLoaded(ctx context.Context) {
	deadline := time.Now().Add(loadTimeout)
	for time.Now().Before(deadline) {
		state, err := i.eval(ctx, "document.readyState")
		if err == nil && state == "complete" {
			return
		}
		if sleep(ctx, 150*time.Millisecond) != nil {
			return
		}
	}
}

// read is the page as it is now.
func (i *instance) read(ctx context.Context, req domain.BrowserRequest) (domain.BrowserPage, error) {
	wantText := req.Action == domain.BrowserRead
	raw, err := i.eval(ctx, listScript+"("+strconv.Itoa(req.MaxElements)+","+strconv.FormatBool(wantText)+")")
	if err != nil {
		return domain.BrowserPage{}, err
	}
	var listed struct {
		Title    string `json:"title"`
		Elements []struct {
			Ref           string `json:"ref"`
			Role          string `json:"role"`
			Name          string `json:"name"`
			Value         string `json:"value"`
			Consequential bool   `json:"consequential"`
		} `json:"elements"`
		More bool   `json:"more"`
		Text string `json:"text"`
	}
	if err := json.Unmarshal([]byte(raw), &listed); err != nil {
		return domain.BrowserPage{}, errors.New("the page could not be read")
	}
	address, err := i.address(ctx)
	if err != nil {
		return domain.BrowserPage{}, err
	}
	// The page's document is the page's to write, so what was read from it
	// is held to the answer's limits here, not by the script that read it.
	i.snapshot = i.states.Add(1)
	i.listed = map[string]control{}
	page := domain.BrowserPage{
		URL: wiretext.Fit(address, urlMax), Title: wiretext.Fit(listed.Title, titleMax), MoreElements: listed.More,
		Snapshot: snapshotName(i.snapshot),
	}
	for index, element := range listed.Elements {
		if req.MaxElements > 0 && index >= req.MaxElements {
			page.MoreElements = true
			break
		}
		if !refPattern.MatchString(element.Ref) {
			continue
		}
		// What the page's script said is what it will say again when the
		// ref is used: the check compares it uncut.
		i.listed[element.Ref] = control{role: element.Role, name: element.Name, consequential: element.Consequential}
		page.Elements = append(page.Elements, domain.BrowserElement{
			Ref: element.Ref, Role: wiretext.Fit(element.Role, roleMax),
			Name: wiretext.Fit(element.Name, nameMax), Value: wiretext.Fit(element.Value, nameMax),
			Consequential: element.Consequential,
		})
	}
	page.Text, page.TextTruncated = cutText(listed.Text, req.MaxTextBytes)
	i.kept.keep(i.tabStorage(ctx, i.session))
	if req.Picture || req.Action == domain.BrowserScreenshot {
		if page.JPEG, err = i.picture(ctx, req.PictureMaxBytes); err != nil {
			return domain.BrowserPage{}, err
		}
	}
	return page, nil
}

// address is where the page is, as the browser says it: the page's own
// scripts have no say in it.
func (i *instance) address(ctx context.Context) (string, error) {
	var history struct {
		CurrentIndex int `json:"currentIndex"`
		Entries      []struct {
			URL string `json:"url"`
		} `json:"entries"`
	}
	if err := i.call(ctx, "Page.getNavigationHistory", nil, &history); err != nil {
		return "", err
	}
	if history.CurrentIndex < 0 || history.CurrentIndex >= len(history.Entries) {
		return "", nil
	}
	return history.Entries[history.CurrentIndex].URL, nil
}

// picture is the page as a JPEG of at most maxBytes: the best quality that fits.
func (i *instance) picture(ctx context.Context, maxBytes int) ([]byte, error) {
	for _, quality := range []int{70, 45, 25} {
		var shot struct {
			Data string `json:"data"`
		}
		if err := i.call(ctx, "Page.captureScreenshot",
			map[string]any{"format": "jpeg", "quality": quality}, &shot); err != nil {
			return nil, err
		}
		raw, err := base64.StdEncoding.DecodeString(shot.Data)
		if err != nil {
			return nil, errors.New("the browser's picture is not one")
		}
		if maxBytes <= 0 || len(raw) <= maxBytes {
			return raw, nil
		}
	}
	return nil, errors.New("the page's picture does not fit the largest image a bot is sent")
}

// cutText keeps the first maxBytes of text, on a whole character.
func cutText(text string, maxBytes int) (string, bool) {
	if maxBytes <= 0 || len(text) <= maxBytes {
		return text, false
	}
	return wiretext.FitBytes(text, maxBytes), true
}

func sleep(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		return nil
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
