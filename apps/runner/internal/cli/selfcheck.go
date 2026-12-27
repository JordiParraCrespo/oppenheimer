package cli

import (
	"context"
	"encoding/json"
	"runtime"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// SelfCheck is what a staged binary runs before it is allowed to become the
// service: it proves this build can resolve its layout, read its identity and
// report a version on this machine's OS and architecture. A wrong-arch or
// truncated binary never reaches this code, which is the point.
func (a *App) SelfCheck(ctx context.Context) ([]byte, error) {
	report := map[string]any{
		"version": a.Version,
		"home":    a.Paths.Home,
		"target":  a.target(),
	}
	facts, err := a.Host.Collect(ctx)
	if err != nil {
		return nil, err
	}
	report["platform"] = facts.Platform
	report["supported"] = facts.Platform.Supported()
	if identity, err := a.Pairing.Identity(); err == nil {
		report["host"] = identity.HostID
		report["channel"] = identity.Channel
	} else {
		report["host"] = "unpaired"
	}
	if !facts.Platform.Supported() {
		return nil, hostdomain.ErrPlatformUnsupported.WithDetail(
			"this build will not run sessions on %s; supported: %s", facts.Platform, hostdomain.SupportedPlatforms())
	}
	return json.MarshalIndent(report, "", "  ")
}

// target is this build's release target, `os/arch`.
func (a *App) target() string { return runtime.GOOS + "/" + runtime.GOARCH }
