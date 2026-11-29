import type {
  HostPreferenceName,
  HostPreferencesChangeDto,
  HostPreferencesDto,
} from '@oppenheimer/shared/schemas/host';

/** The variable on the host that pins each preference, named where the console says so. */
export const PREFERENCE_VARIABLES: Record<HostPreferenceName, string> = {
  idleStop: 'RUNNER_IDLE_STOP',
  agentUpdates: 'RUNNER_AGENT_UPDATES',
  whatsapp: 'RUNNER_WHATSAPP',
  telegram: 'RUNNER_TELEGRAM',
  deviceScreenWidth: 'RUNNER_DEVICE_SCREEN_WIDTH',
};

/** A host's Settings rows; each names its copy (`hosts.preferences.<id>`). */
export type PreferenceRowId = HostPreferenceName | 'releaseChannel';

/** The preferences that are a switch: on unless the host says `off`. */
export type SwitchRowId = 'agentUpdates' | 'whatsapp' | 'telegram';

/** The preferences picked from a list of values. */
export type SelectRowId = 'idleStop' | 'deviceScreenWidth' | 'releaseChannel';

/** The dialog's groups, in the order drawn; each names its copy (`hosts.preferences.groups.<id>`). */
export const PREFERENCE_GROUPS: readonly {
  id: 'sessions' | 'runner' | 'bots';
  rows: readonly PreferenceRowId[];
}[] = [
  { id: 'sessions', rows: ['idleStop', 'agentUpdates'] },
  { id: 'runner', rows: ['releaseChannel', 'deviceScreenWidth'] },
  { id: 'bots', rows: ['whatsapp', 'telegram'] },
];

export function isSwitchRow(row: PreferenceRowId): row is SwitchRowId {
  return row === 'agentUpdates' || row === 'whatsapp' || row === 'telegram';
}

/** What `default` means for each list, so a select shows the value in effect, never "Default". */
const DEFAULTS: Record<SelectRowId, string> = {
  idleStop: '2h',
  deviceScreenWidth: '720',
  releaseChannel: 'stable',
};

const CHOICES: Record<SelectRowId, readonly string[]> = {
  idleStop: ['30m', '1h', '2h', '4h', '8h', '24h', 'off'],
  deviceScreenWidth: ['480', '720', '1080', 'full'],
  releaseChannel: ['stable', 'beta'],
};

/** Whether a choice is what the host runs with when nothing is chosen, labelled so. */
export function isDefaultChoice(row: SelectRowId, value: string): boolean {
  return DEFAULTS[row] === value;
}

/** The value a select shows: the host's, with `default` read as what it means. */
export function selectValue(preferences: HostPreferencesDto, row: SelectRowId): string {
  const value = preferences[row];
  return value === 'default' ? DEFAULTS[row] : value;
}

/**
 * The values a select offers: its fixed choices, and the host's own value when
 * it is none of them (a `90m` set on the host), so the select never shows a
 * value it does not list.
 */
export function selectChoices(row: SelectRowId, current: string): string[] {
  const fixed = CHOICES[row];
  return fixed.includes(current) ? [...fixed] : [...fixed, current];
}

/** Whether a switch is on: anything but `off`, the rule the runner reads it with. */
export function switchOn(preferences: HostPreferencesDto, row: SwitchRowId): boolean {
  return preferences[row] !== 'off';
}

/** Whether the host's environment sets a row, so the console cannot change it. */
export function isPinned(preferences: HostPreferencesDto, row: PreferenceRowId): boolean {
  return row !== 'releaseChannel' && preferences.pinned.includes(row);
}

/**
 * The change one pick makes: that row alone, so the others are left as the
 * host has them. Picking the default value (2 hours, 720 px, a switch on)
 * clears the host's choice rather than saving a copy of the default.
 */
export function changeOf(row: PreferenceRowId, value: string): HostPreferencesChangeDto {
  const isDefault = isSwitchRow(row) ? value === 'on' : DEFAULTS[row] === value;
  const saved = isDefault && row !== 'releaseChannel' ? 'default' : value;
  return { [row]: saved } as HostPreferencesChangeDto;
}
