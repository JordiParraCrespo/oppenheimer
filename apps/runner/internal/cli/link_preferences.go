package cli

// The host's preferences on the link: the console's choices for idle stop,
// agent updates, the bots' channels, the device screen width and the release
// channel, which ride `host.settings.set` (product/design/runner/runner.md
// §13). They are kept in the pairing identity's config.json and read once,
// when `run` starts, so a change restarts the service to apply it.

import (
	"context"
	"log/slog"
	"time"

	hostlink "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// linkPreferences is the host link handler's Preferences, over the pairing
// identity and the service manager.
type linkPreferences struct{ h *linkHandler }

var _ hostlink.Preferences = linkPreferences{}

// Save writes the preferences the message gives, after checking every one,
// so a value that does not read changes nothing. One the runner's
// environment sets is left alone (the answer names it pinned).
func (p linkPreferences) Save(m link.HostSettingsSet) (changed bool, err error) {
	if m.IdleStop == "" && m.AgentUpdates == "" && m.Whatsapp == "" && m.Telegram == "" &&
		m.DeviceScreenWidth == "" && m.ReleaseChannel == "" {
		return false, nil
	}
	pairing := p.h.app.Pairing
	if pairing == nil {
		return false, problem.ErrValidation.WithDetail("this runner keeps no preferences; nothing changed")
	}
	identity, err := pairing.Identity()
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
		if _, err := pairing.SetPreferences(changes); err != nil {
			return false, err
		}
	}
	if moveChannel {
		if _, err := pairing.SetChannel(channel); err != nil {
			return len(changes) > 0, err
		}
	}
	return len(changes) > 0 || moveChannel, nil
}

// Current is the host's preferences as saved, each as it will be in effect:
// the environment's value where it sets one, else the saved choice. Read
// from config.json, not from what this process started with, so the answer
// to a change already shows it.
func (p linkPreferences) Current(restarting bool) *link.HostPreferences {
	if p.h.app.Pairing == nil {
		return nil
	}
	identity, err := p.h.app.Pairing.Identity()
	if err != nil {
		return nil
	}
	value := func(env string) string {
		return effectivePreference(env, settingFrom(env, identity.Preferences))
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

// Restarts reports whether the service manager runs this runner, so a
// restart would bring it back. One started by hand applies a change the next
// time it starts.
func (p linkPreferences) Restarts() bool {
	if p.h.app.Service == nil {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	status, err := p.h.app.Service.Status(ctx)
	return err == nil && status.Running
}

// Restart restarts the service once the answer has left, the way an update
// does: sessions live in tmux and are adopted again.
func (p linkPreferences) Restart() {
	time.Sleep(time.Second)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := p.h.app.Service.Restart(ctx); err != nil {
		p.h.logger.Warn("could not restart to apply the host's preferences; they apply at the next start",
			slog.Any("error", err))
	}
}
