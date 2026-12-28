package linkhandler

// `host.settings.set`: a bot changes this host's browser, screen or exec
// switch because the person asked it to,
// writing the same files `runner browser`, `runner computer` and `runner
// exec` do; and the control plane sends the account's "Show sessions in the
// Claude app" as remoteControl, at each hello and when it changes. Answered
// with `host.settings`, what the host now allows, or `command.failed` with
// the code of the file that could not be written. The console's choices for
// the host's preferences ride the same message (Preferences, below).

import (
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

func (h *Handler) setSettings(m link.HostSettingsSet) {
	change := app.SettingsChange{Allow: m.ExecAllow}
	if on, ok := switchState(m.Browser); ok {
		change.Browser = &on
	}
	if on, ok := switchState(m.Computer); ok {
		change.Computer = &on
	}
	if m.ExecMode != "" {
		mode, err := domain.ParseExecMode(m.ExecMode)
		if err != nil {
			h.port.Fail(m.CommandID, domain.ErrExecEntry.WithDetail("%v", err).WithCause(err))
			return
		}
		change.ExecMode = &mode
	}
	if on, ok := switchState(m.RemoteControl); ok {
		// Before the other switches: a claude that cannot take the flag
		// refuses the whole change, and nothing is written.
		if err := h.host.SetRemoteControlPolicy(h.port.Life(), domain.RemoteControlPolicy{Enabled: on}); err != nil {
			h.port.Fail(m.CommandID, err)
			return
		}
	}
	changed := false
	if h.prefs != nil {
		saved, err := h.prefs.Save(m)
		if err != nil {
			h.port.Fail(m.CommandID, err)
			return
		}
		changed = saved
	}
	settings, err := h.host.ApplySettings(change)
	if err != nil {
		h.port.Fail(m.CommandID, err)
		return
	}
	restarting := changed && h.prefs.Restarts()
	var preferences *link.HostPreferences
	if h.prefs != nil {
		preferences = h.prefs.Current(restarting)
	}
	allow := settings.Exec.Allow
	if allow == nil {
		allow = []string{}
	}
	_ = h.port.Send(link.HostSettings{
		Type: link.TypeHostSettings, CommandID: m.CommandID,
		Browser: switchWord(settings.Browser), Computer: switchWord(settings.Computer),
		ExecMode: string(settings.Exec.Mode), ExecAllow: allow,
		RemoteControl: h.remoteControlWord(),
		Preferences:   preferences,
	})
	if restarting {
		crash.Go("restarting for a changed setting", func() { h.prefs.Restart() })
	}
}

// remoteControlWord is the switch as the answer reports it, "" (left out)
// when it cannot be read.
func (h *Handler) remoteControlWord() string {
	policy, err := h.host.RemoteControlPolicy()
	if err != nil {
		return ""
	}
	return switchWord(policy.Enabled)
}

// switchState reads "on" or "off"; anything else leaves the switch alone.
func switchState(value string) (on, given bool) {
	switch value {
	case "on":
		return true, true
	case "off":
		return false, true
	}
	return false, false
}

func switchWord(on bool) string {
	if on {
		return "on"
	}
	return "off"
}
