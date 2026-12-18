package cli

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"

	hostapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// homeVault keeps a bot's home off the host, on the control plane, so the
// home can move: after a commit the runner sends the home's git bundle, and a
// host that is to run a home it has no history for fetches it. The route
// names the home, never the host: the assertion is the host, and the control
// plane answers only the bot's home host.
type homeVault struct {
	// origin answers the control plane this host is paired with, read when
	// it is needed, since the daemon starts before it may be paired.
	origin    func() (string, error)
	bootToken func(context.Context) (string, error)
	version   string
	client    *http.Client
}

var _ hostapp.BotHomeVault = homeVault{}

func (v homeVault) target(home string) (string, error) {
	origin, err := v.origin()
	if err != nil {
		return "", err
	}
	return strings.TrimRight(origin, "/") + "/api/v1/hosts/self/bots/" + url.PathEscape(home) + "/home", nil
}

func (v homeVault) request(ctx context.Context, method, home string, body io.Reader) (*http.Request, error) {
	target, err := v.target(home)
	if err != nil {
		return nil, err
	}
	token, err := v.bootToken(ctx)
	if err != nil {
		return nil, fmt.Errorf("mint the assertion: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, method, target, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("User-Agent", "oppenheimer-runner/"+v.version)
	return req, nil
}

// Put uploads the bundle at path. One over the limit is not sent: the home
// stays where it is, and the log says why it cannot move.
func (v homeVault) Put(ctx context.Context, home, path string) error {
	file, err := os.Open(path) //nolint:gosec // a temp file the runner wrote
	if err != nil {
		return err
	}
	defer file.Close() //nolint:errcheck // read-only
	info, err := file.Stat()
	if err != nil {
		return err
	}
	if info.Size() > link.BotHomeBundleMaxBytes {
		return fmt.Errorf("the home's history is %d bytes, over the %d a home can move with", info.Size(), link.BotHomeBundleMaxBytes)
	}
	req, err := v.request(ctx, http.MethodPut, home, file)
	if err != nil {
		return err
	}
	req.ContentLength = info.Size()
	req.Header.Set("Content-Type", "application/octet-stream")
	resp, err := v.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close() //nolint:errcheck // nothing to read
	if resp.StatusCode/100 != 2 {
		return fmt.Errorf("the control plane answered %d for the home", resp.StatusCode)
	}
	return nil
}

// Get writes the kept bundle to path, unless it is the one whose digest is
// known (304) or none is kept.
func (v homeVault) Get(ctx context.Context, home, path, known string) (hostapp.BotHomeKept, error) {
	req, err := v.request(ctx, http.MethodGet, home, nil)
	if err != nil {
		return hostapp.BotHomeNotKept, err
	}
	if known != "" {
		req.Header.Set("If-None-Match", `"`+known+`"`)
	}
	resp, err := v.client.Do(req)
	if err != nil {
		return hostapp.BotHomeNotKept, err
	}
	defer resp.Body.Close() //nolint:errcheck // read below
	switch {
	case resp.StatusCode == http.StatusNotModified:
		return hostapp.BotHomeKeptUnchanged, nil
	case resp.StatusCode == http.StatusNoContent, resp.StatusCode == http.StatusNotFound:
		// None kept, or a control plane that keeps none yet: the home
		// starts new from its record, as it did before homes could move.
		return hostapp.BotHomeNotKept, nil
	case resp.StatusCode != http.StatusOK:
		return hostapp.BotHomeNotKept, fmt.Errorf("the control plane answered %d for the home", resp.StatusCode)
	}
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600) //nolint:gosec // a temp path the runner chose
	if err != nil {
		return hostapp.BotHomeNotKept, err
	}
	n, err := io.Copy(file, io.LimitReader(resp.Body, link.BotHomeBundleMaxBytes+1))
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return hostapp.BotHomeNotKept, err
	}
	if n > link.BotHomeBundleMaxBytes {
		return hostapp.BotHomeNotKept, fmt.Errorf("the home's history is over %d bytes", link.BotHomeBundleMaxBytes)
	}
	return hostapp.BotHomeKeptFetched, nil
}
