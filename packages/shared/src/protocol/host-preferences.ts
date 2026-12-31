/**
 * The forms a host's preferences take on the link and in the API
 * (`host.settings.set`, `PUT /hosts/{id}/preferences`): plain constants, with
 * no schema and no side effect, so the DTO schemas and the console read them
 * without loading the protocol.
 */

/**
 * A host preference that is a switch: `default` clears the host's own choice,
 * so the runner's default (on) applies again.
 */
export const HOST_PREFERENCE_SWITCHES = ['default', 'on', 'off'] as const;
export type HostPreferenceSwitch = (typeof HOST_PREFERENCE_SWITCHES)[number];

/** The release channels a host can follow. */
export const HOST_RELEASE_CHANNELS = ['stable', 'beta'] as const;
export type HostReleaseChannel = (typeof HOST_RELEASE_CHANNELS)[number];

/**
 * How long an idle session runs before the host stops it: `default` (the
 * runner's, 2h), `off` (never), or a whole number of minutes or hours (`90m`,
 * `4h`), the form `RUNNER_IDLE_STOP` takes.
 */
export const HOST_IDLE_STOP_PATTERN = /^(default|off|[1-9][0-9]{0,3}[mh])$/;
export const HOST_IDLE_STOP_MAX_CHARS = 8;

/**
 * The widest a device's screen goes to the console: `default` (720), `full`
 * (the device's own), or pixels from 160 to 4096, the form
 * `RUNNER_DEVICE_SCREEN_WIDTH` takes.
 */
export const HOST_DEVICE_SCREEN_WIDTH_PATTERN = /^(default|full|[1-9][0-9]{2,3})$/;
export const HOST_DEVICE_SCREEN_WIDTH_MAX_CHARS = 8;

/**
 * The preferences a host's `preferences` block can say were set on the host
 * itself, by the variable of that name in the runner's environment: those win
 * over the console's, which cannot change them.
 */
export const HOST_PREFERENCE_NAMES = [
  'idleStop',
  'agentUpdates',
  'whatsapp',
  'telegram',
  'deviceScreenWidth',
] as const;
export type HostPreferenceName = (typeof HOST_PREFERENCE_NAMES)[number];
