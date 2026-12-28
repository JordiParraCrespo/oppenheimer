import type { PreferenceRowId } from '@oppenheimer/frontend-consumer';

/** The dialog's groups, in the order drawn; each names its copy (`hosts.preferences.groups.<id>`). */
export const PREFERENCE_GROUPS: readonly {
  id: 'sessions' | 'runner' | 'bots';
  rows: readonly PreferenceRowId[];
}[] = [
  { id: 'sessions', rows: ['idleStop', 'agentUpdates'] },
  { id: 'runner', rows: ['releaseChannel', 'deviceScreenWidth'] },
  { id: 'bots', rows: ['whatsapp', 'telegram'] },
];
