package daemon

import (
	"crypto/ed25519"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"

	pairfile "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/file"

	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"

	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
)

// newPreferencesHarness is the settings harness on a paired host: its
// config.json is where the console's choices are kept.
func newPreferencesHarness(t *testing.T) (*settingsHarness, *pairfile.Store) {
	t.Helper()
	s := newSettingsHarness(t)
	store := pairfile.New(t.TempDir())
	_, key, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Save(pairdomain.Identity{HostID: "host-1", Name: "optimus", ControlPlaneURL: "https://cp.example.com", Fingerprint: "ab", Channel: pairdomain.ChannelStable}, key); err != nil {
		t.Fatal(err)
	}
	s.h.daemon.Pairing = pairapp.New(pairapp.Options{Store: store})
	return s, store
}

func savedIdentity(t *testing.T, store *pairfile.Store) pairdomain.Identity {
	t.Helper()
	identity, _, err := store.Load()
	if err != nil {
		t.Fatal(err)
	}
	return identity
}

// The console sets a host's idle stop, turns WhatsApp off and moves it to
// beta: each is saved in config.json in the form its variable takes, and the
// answer says what is now in effect. Breaks if a choice from the console is
// lost on the host, which would leave the setting only in the environment the
// service was installed with.
func TestTheConsoleSavesAHostsPreferences(t *testing.T) {
	s, store := newPreferencesHarness(t)
	const id = "88888888-8888-4888-8888-888888888881"
	s.set(t, id, map[string]any{"idleStop": "4h", "whatsapp": "off", "releaseChannel": "beta"})

	got := s.sent.waitFor(t, "host.settings", isHostSettings(id)).(link.HostSettings)
	p := got.Preferences
	if p == nil || p.IdleStop != "4h" || p.Whatsapp != "off" || p.Telegram != "default" ||
		p.ReleaseChannel != "beta" || len(p.Pinned) != 0 {
		t.Fatalf("answered %+v", p)
	}
	identity := savedIdentity(t, store)
	if identity.Preferences[layout.EnvIdleStop] != "4h" || identity.Preferences[layout.EnvWhatsApp] != "off" ||
		identity.Channel != pairdomain.ChannelBeta {
		t.Fatalf("config.json holds %+v", identity)
	}

	const again = "88888888-8888-4888-8888-888888888882"
	s.set(t, again, map[string]any{"idleStop": "default"})
	s.sent.waitFor(t, "host.settings", isHostSettings(again))
	if _, kept := savedIdentity(t, store).Preferences[layout.EnvIdleStop]; kept {
		t.Fatal("default did not clear the saved idle stop")
	}
}

// A variable in the runner's environment wins: the console's choice for it is
// not saved, and the answer names it pinned with the environment's value.
// Breaks if the console could appear to change what the host's own
// environment decides.
func TestTheEnvironmentPinsAPreference(t *testing.T) {
	t.Setenv(layout.EnvTelegram, "off")
	s, store := newPreferencesHarness(t)
	const id = "88888888-8888-4888-8888-888888888883"
	s.set(t, id, map[string]any{"telegram": "on"})

	got := s.sent.waitFor(t, "host.settings", isHostSettings(id)).(link.HostSettings)
	if got.Preferences == nil || got.Preferences.Telegram != "off" ||
		len(got.Preferences.Pinned) != 1 || got.Preferences.Pinned[0] != "telegram" {
		t.Fatalf("answered %+v", got.Preferences)
	}
	if _, saved := savedIdentity(t, store).Preferences[layout.EnvTelegram]; saved {
		t.Fatal("a pinned preference was saved")
	}
}

// A value the variable would not take changes nothing at all, not even the
// preferences given beside it. Breaks if half a request lands.
func TestAPreferenceThatDoesNotReadChangesNothing(t *testing.T) {
	s, store := newPreferencesHarness(t)
	const id = "88888888-8888-4888-8888-888888888884"
	s.set(t, id, map[string]any{"idleStop": "90m", "deviceScreenWidth": "99"})

	failed := s.sent.waitFor(t, "command.failed", func(sent any) bool {
		f, ok := sent.(link.CommandFailed)
		return ok && f.CommandID == id
	}).(link.CommandFailed)
	if failed.Code != "RUNNER_001" {
		t.Fatalf("failed with %+v", failed)
	}
	if prefs := savedIdentity(t, store).Preferences; len(prefs) != 0 {
		t.Fatalf("config.json changed: %+v", prefs)
	}
}

// What a preference is in effect at, when `run` reads it: the environment,
// else the saved choice, else the default. Breaks if a saved choice is
// ignored at start, or overrides a variable the host set on purpose.
func TestASettingReadsTheEnvironmentThenTheSavedChoice(t *testing.T) {
	app := &Daemon{Deps: Deps{Homes: personsHomes{}, Preferences: map[string]string{layout.EnvIdleStop: "4h", layout.EnvAgentUpdates: "off"}}}
	if got := app.setting(layout.EnvIdleStop); got != "4h" {
		t.Fatalf("idle stop = %q, want the saved 4h", got)
	}
	if layout.AgentUpdatesEnabled(app.setting(layout.EnvAgentUpdates)) {
		t.Fatal("agent updates are on although the console turned them off")
	}
	if !layout.WhatsAppEnabled(app.setting(layout.EnvWhatsApp)) {
		t.Fatal("WhatsApp is off with nothing setting it")
	}
	t.Setenv(layout.EnvIdleStop, "30m")
	if got := app.setting(layout.EnvIdleStop); got != "30m" {
		t.Fatalf("idle stop = %q, want the environment's 30m", got)
	}
}

// What a host reports for a setting its environment spells its own way: as the
// runner applies it, in a word the protocol takes. Breaks if a host installed
// with RUNNER_AGENT_UPDATES=OFF answers `OFF`, which the control plane drops,
// and with it every `host.settings` answer, the bots' switch changes included.
func TestASpellingFromTheEnvironmentIsReportedAsTheRunnerAppliesIt(t *testing.T) {
	cases := []struct{ env, value, want string }{
		{layout.EnvAgentUpdates, "OFF", "off"},
		{layout.EnvAgentUpdates, "0", "on"},
		{layout.EnvWhatsApp, "false", "on"},
		{layout.EnvTelegram, "", "default"},
		{layout.EnvIdleStop, "OFF", "off"},
		{layout.EnvIdleStop, "1h30m", "1h30m"},
		{layout.EnvIdleStop, "soon", "default"},
		{layout.EnvIdleStop, "000000000000000090m", "1h30m0s"},
		{layout.EnvIdleStop, "123456789012345ns", "2058m"},
		{layout.EnvDeviceScreenWidth, "FULL", "full"},
		{layout.EnvDeviceScreenWidth, "99", "default"},
		{layout.EnvDeviceScreenWidth, "00000000000000720", "720"},
	}
	for _, c := range cases {
		if got := layout.EffectivePreference(c.env, c.value); got != c.want {
			t.Errorf("%s=%q is reported %q, want %q", c.env, c.value, got, c.want)
		}
	}
}
