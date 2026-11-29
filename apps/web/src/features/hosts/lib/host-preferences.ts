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

/** A host's Settings rows, in the order drawn; each names its copy (`hosts.preferences.<id>.*`). */
export type PreferenceRowId = HostPreferenceName | 'releaseChannel';
export const PREFERENCE_ROWS: readonly PreferenceRowId[] = [
  'idleStop',
  'agentUpdates',
  'whatsapp',
  'telegram',
  'deviceScreenWidth',
  'releaseChannel',
];

const IDLE_STOPS = ['default', '30m', '1h', '4h', '8h', '24h', 'off'] as const;
const SCREEN_WIDTHS = ['default', '480', '1080', 'full'] as const;
const SWITCHES = ['default', 'on', 'off'] as const;
const CHANNELS = ['stable', 'beta'] as const;

/**
 * The values a row offers: its fixed choices, and the host's own value when
 * it is none of them (a `90m` set on the host), so the select never shows a
 * value it does not list.
 */
export function preferenceChoices(row: PreferenceRowId, current: string): string[] {
  const fixed: readonly string[] =
    row === 'idleStop'
      ? IDLE_STOPS
      : row === 'deviceScreenWidth'
        ? SCREEN_WIDTHS
        : row === 'releaseChannel'
          ? CHANNELS
          : SWITCHES;
  return fixed.includes(current) ? [...fixed] : [...fixed, current];
}

/** What a row shows now. */
export function preferenceValue(preferences: HostPreferencesDto, row: PreferenceRowId): string {
  return preferences[row];
}

/** Whether the host's environment sets a row, so the console cannot change it. */
export function isPinned(preferences: HostPreferencesDto, row: PreferenceRowId): boolean {
  return row !== 'releaseChannel' && preferences.pinned.includes(row);
}

/** The change one pick makes: that row alone, so the others are left as the host has them. */
export function changeOf(row: PreferenceRowId, value: string): HostPreferencesChangeDto {
  return { [row]: value } as HostPreferencesChangeDto;
}
