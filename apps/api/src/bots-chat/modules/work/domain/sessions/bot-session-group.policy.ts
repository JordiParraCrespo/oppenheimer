import type { SessionGroup } from '@oppenheimer/shared';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';

/**
 * What the console's dot says about a session (`SessionGroup`), in words a
 * model can act on: the same group the person sees beside it in the sidebar.
 */
export const SESSION_GROUP_PHRASES: Readonly<Record<SessionGroup, string>> = {
  working: 'the agent is at work',
  'waiting-on-you': promptText('sessions/tools.session-group-phrases-waiting-on-you'),
  'ready-for-review': promptText('sessions/tools.session-group-phrases-ready-for-review'),
  landing: promptText('sessions/tools.session-group-phrases-landing'),
  idle: promptText('sessions/tools.session-group-phrases-idle'),
  resolved: 'closed',
};

/**
 * How `sessions_list` reads a `group` filter. The group is derived on read
 * against the clock, so no index holds it: `resolved` is also a stored state
 * and pages like any filter; any other group is read off the `scan` newest
 * sessions and filtered here. Null when no group is asked for.
 */
export function groupScanOf(
  group: SessionGroup | undefined,
  scan: number,
): { state: 'resolved' } | { scan: number; group: SessionGroup } | null {
  if (group === undefined) return null;
  return group === 'resolved' ? { state: 'resolved' } : { scan, group };
}
