package cli

// A host's preferences (`host.preferences`): settings the person chooses from
// the console instead of the runner's environment at install. Each is saved
// in config.json under the name of the environment variable that would set
// it, in that variable's form, so the two read the same way; the variable,
// when the runner's environment has it, wins, and the console says so.

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// hostPreference is one setting the console can choose: the variable it is
// read from, and the name the link gives it.
type hostPreference struct {
	env  string
	name string
}

// hostPreferences are the settings a host takes from the console, in the
// order the link lists them. RUNNER_DEVICES and Argent's locations stay the
// environment's: they describe this machine, not a choice about it.
var hostPreferences = []hostPreference{
	{EnvIdleStop, "idleStop"},
	{EnvAgentUpdates, "agentUpdates"},
	{EnvWhatsApp, "whatsapp"},
	{EnvTelegram, "telegram"},
	{EnvDeviceScreenWidth, "deviceScreenWidth"},
}

// preferenceDefault is the link's word for a preference left to the runner.
const preferenceDefault = "default"

// setting is the value a host preference is in effect at: the runner's
// environment, else the host's saved choice, else empty, the default.
func (a *App) setting(env string) string {
	return settingFrom(env, a.Preferences)
}

// settingFrom is setting over a given set of saved choices.
func settingFrom(env string, saved map[string]string) string {
	if value := strings.TrimSpace(os.Getenv(env)); value != "" {
		return value
	}
	return saved[env]
}

// effectivePreference is how the link says a preference read from env, as
// the runner applies it rather than as it was spelled: a switch is `on` or
// `off` by the rule the runner reads it with (anything but `off` is on), and
// a value the runner would ignore for its default is `default`. An answer
// carrying a spelling the protocol does not take (`OFF`, `0`) would be
// dropped by the control plane, and every `host.settings` with it.
func effectivePreference(env, value string) string {
	if value == "" {
		return preferenceDefault
	}
	switch env {
	case EnvAgentUpdates, EnvWhatsApp, EnvTelegram:
		if AgentUpdatesEnabled(value) {
			return "on"
		}
		return "off"
	case EnvIdleStop:
		after, problem := IdleStop(value)
		switch {
		case problem != "":
			return preferenceDefault
		case after == 0:
			return "off"
		case len(value) > maxPreferenceWord:
			// Go's own form can be longer still (`34h17m36.789012345s`);
			// whole minutes always fit, and are what the runner checks at.
			if word := after.String(); len(word) <= maxPreferenceWord {
				return word
			}
			return fmt.Sprintf("%dm", int64(after.Round(time.Minute)/time.Minute))
		}
	case EnvDeviceScreenWidth:
		width, err := deviceScreenWidth(value)
		switch {
		case err != nil:
			return preferenceDefault
		case width == 0:
			return "full"
		}
		return strconv.Itoa(width)
	}
	return value
}

// maxPreferenceWord is the longest value the link's `preferences` carries.
const maxPreferenceWord = 16

// pinnedByEnvironment reports whether the runner's environment sets env, so a
// choice from the console cannot change it.
func pinnedByEnvironment(env string) bool {
	return strings.TrimSpace(os.Getenv(env)) != ""
}

// preferenceValue checks a value the console sent for the preference read
// from env and answers it as it is saved: `default` clears the choice (empty),
// anything else must read the way the variable does.
func preferenceValue(env, value string) (string, error) {
	if value == preferenceDefault {
		return "", nil
	}
	switch env {
	case EnvIdleStop:
		if _, problem := IdleStop(value); problem != "" {
			return "", fmt.Errorf("%s", problem)
		}
	case EnvAgentUpdates, EnvWhatsApp, EnvTelegram:
		if value != "on" && value != "off" {
			return "", fmt.Errorf("%s: %q is not on, off or default", env, value)
		}
	case EnvDeviceScreenWidth:
		if _, err := deviceScreenWidth(value); err != nil {
			return "", err
		}
	}
	return value, nil
}
