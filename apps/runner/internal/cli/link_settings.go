package cli

// `host.settings.set`: a bot changes this host's browser, screen or exec
// switch because the person asked it to (product/design/bots/bots.md §4.2, "The host's switches"),
// writing the same files `runner browser`, `runner computer` and `runner
// exec` do. Answered with `host.settings`, what the host now allows, or
// `command.failed` with the code of the file that could not be written.

import (
	"context"
	"log/slog"
	"os"
	"strings"
	"time"

	hostapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// laneSettings is one lane for the host: two changes write the same files in
// the order they were sent.
const laneSettings = "settings"

func (h *linkHandler) setSettings(m link.HostSettingsSet) {
	change := hostapp.SettingsChange{Allow: m.ExecAllow}
	if on, ok := switchState(m.Browser); ok {
		change.Browser = &on
	}
	if on, ok := switchState(m.Computer); ok {
		change.Computer = &on
	}
	if m.ExecMode != "" {
		mode, err := hostdomain.ParseExecMode(m.ExecMode)
		if err != nil {
			h.fail(m.CommandID, hostdomain.ErrExecEntry.WithDetail("%v", err).WithCause(err))
			return
		}
		change.ExecMode = &mode
	}
	changed, err := h.savePreferences(m)
	if err != nil {
		h.fail(m.CommandID, err)
		return
	}
	settings, err := h.app.Host.ApplySettings(change)
	if err != nil {
		h.fail(m.CommandID, err)
		return
	}
	allow := settings.Exec.Allow
	if allow == nil {
		allow = []string{}
	}
	restarting := changed && h.runsAsService()
	_ = h.client.Send(link.HostSettings{
		Type: link.TypeHostSettings, CommandID: m.CommandID,
		Browser: switchWord(settings.Browser), Computer: switchWord(settings.Computer),
		ExecMode: string(settings.Exec.Mode), ExecAllow: allow,
		Preferences: h.preferencesNow(restarting),
	})
	if restarting {
		go h.restartForPreferences()
	}
}

// savePreferences writes the preferences the message gives, after checking
// every one, so a value that does not read changes nothing. One the runner's
// environment sets is left alone (the answer names it pinned). It reports
// whether anything changed, which the runner restarts to apply: each is read
// once, when `run` starts.
func (h *linkHandler) savePreferences(m link.HostSettingsSet) (changed bool, err error) {
	if m.IdleStop == "" && m.AgentUpdates == "" && m.Whatsapp == "" && m.Telegram == "" &&
		m.DeviceScreenWidth == "" && m.ReleaseChannel == "" {
		return false, nil
	}
	identity, err := h.app.Pairing.Identity()
	if err != nil {
		return false, err
	}
	given := map[string]string{
		EnvIdleStop: m.IdleStop, EnvAgentUpdates: m.AgentUpdates, EnvWhatsApp: m.Whatsapp,
		EnvTelegram: m.Telegram, EnvDeviceScreenWidth: m.DeviceScreenWidth,
	}
	changes := map[string]string{}
	for env, value := range given {
		if value == "" || pinnedByEnvironment(env) {
			continue
		}
		saved, err := preferenceValue(env, value)
		if err != nil {
			return false, problem.ErrValidation.WithDetail("%v; nothing changed", err).WithCause(err)
		}
		if saved != identity.Preferences[env] {
			changes[env] = saved
		}
	}
	channel := pairdomain.Channel(m.ReleaseChannel)
	moveChannel := m.ReleaseChannel != "" && channel != identity.Channel
	if moveChannel && !channel.Valid() {
		return false, problem.ErrValidation.WithDetail("unknown release channel %q; nothing changed", m.ReleaseChannel)
	}
	if len(changes) > 0 {
		if _, err := h.app.Pairing.SetPreferences(changes); err != nil {
			return false, err
		}
	}
	if moveChannel {
		if _, err := h.app.Pairing.SetChannel(channel); err != nil {
			return len(changes) > 0, err
		}
	}
	return len(changes) > 0 || moveChannel, nil
}

// preferencesNow is the host's preferences as saved, each as it will be in
// effect: the environment's value where it sets one, else the saved choice.
// Read from config.json, not from what this process started with, so the
// answer to a change already shows it.
func (h *linkHandler) preferencesNow(restarting bool) *link.HostPreferences {
	if h.app.Pairing == nil {
		return nil
	}
	identity, err := h.app.Pairing.Identity()
	if err != nil {
		return nil
	}
	value := func(env string) string {
		if set := strings.TrimSpace(os.Getenv(env)); set != "" {
			return set
		}
		return preferenceWord(identity.Preferences[env])
	}
	pinned := []string{}
	for _, preference := range hostPreferences {
		if pinnedByEnvironment(preference.env) {
			pinned = append(pinned, preference.name)
		}
	}
	channel := string(identity.Channel)
	if channel == "" {
		channel = string(pairdomain.ChannelStable)
	}
	return &link.HostPreferences{
		IdleStop: value(EnvIdleStop), AgentUpdates: value(EnvAgentUpdates),
		Whatsapp: value(EnvWhatsApp), Telegram: value(EnvTelegram),
		DeviceScreenWidth: value(EnvDeviceScreenWidth), ReleaseChannel: channel,
		Pinned: pinned, Restarting: restarting,
	}
}

// runsAsService reports whether the service manager runs this runner, so a
// restart would bring it back. One started by hand applies a change the next
// time it starts.
func (h *linkHandler) runsAsService() bool {
	if h.app.Service == nil {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	status, err := h.app.Service.Status(ctx)
	return err == nil && status.Running
}

// restartForPreferences restarts the service once the answer has left, the
// way an update does: sessions live in tmux and are adopted again.
func (h *linkHandler) restartForPreferences() {
	time.Sleep(time.Second)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := h.app.Service.Restart(ctx); err != nil {
		h.logger.Warn("could not restart to apply the host's preferences; they apply at the next start",
			slog.Any("error", err))
	}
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
