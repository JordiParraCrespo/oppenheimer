import {
  AlarmClock,
  Bot,
  ChartColumn,
  FileStack,
  GitPullRequest,
  Inbox,
  Layers,
  Terminal,
} from '@oppenheimer/design-system-web/icons';
import type { ConsoleList } from '@/lib/console';
import { RAIL_ROUTES, type RailItemId } from './rail-landing';

/**
 * What each rail item looks like and stands for: the console lists it
 * switches to (Plan is the tasks board and the calendar), its name, the one
 * the phone's tab bar prints under the glyph (shorter where the name does not
 * fit there), and its glyph. The ids, routes and order are `rail-landing.ts`'s.
 */
const LOOK = {
  inbox: { lists: ['inbox'], labelKey: 'nav.inbox', shortLabelKey: 'nav.inbox', Icon: Inbox },
  bots: {
    lists: ['bots'],
    labelKey: 'nav.employees',
    shortLabelKey: 'nav.employeesShort',
    Icon: Bot,
  },
  sessions: {
    lists: ['sessions'],
    labelKey: 'nav.sessions',
    shortLabelKey: 'nav.sessions',
    Icon: Terminal,
  },
  pulls: {
    lists: ['pulls'],
    labelKey: 'nav.pullRequests',
    shortLabelKey: 'nav.pullRequestsShort',
    Icon: GitPullRequest,
  },
  automations: {
    lists: ['automations'],
    labelKey: 'nav.automations',
    shortLabelKey: 'nav.automationsShort',
    Icon: AlarmClock,
  },
  plan: {
    lists: ['tasks', 'calendar'],
    labelKey: 'nav.plan',
    shortLabelKey: 'nav.plan',
    Icon: Layers,
  },
  analytics: {
    lists: ['analytics'],
    labelKey: 'nav.analytics',
    shortLabelKey: 'nav.analytics',
    Icon: ChartColumn,
  },
  artifacts: {
    lists: ['artifacts'],
    labelKey: 'nav.artifacts',
    shortLabelKey: 'nav.artifacts',
    Icon: FileStack,
  },
} as const satisfies Record<
  RailItemId,
  { lists: readonly ConsoleList[]; labelKey: string; shortLabelKey: string; Icon: unknown }
>;

const RAIL = RAIL_ROUTES.map((item) => ({ ...item, ...LOOK[item.id] }));

export type RailEntry = (typeof RAIL)[number];

const BY_ID = new Map<string, RailEntry>(RAIL.map((entry) => [entry.id, entry]));

export function railEntry(id: string): RailEntry | undefined {
  return BY_ID.get(id);
}

/**
 * The phone's tab bar, in its order whatever the reader dragged: Inbox, Plan,
 * Sessions, Employees. The rest are the phone's menu, at the head of the
 * sidebar drawer (`ConsoleMenu`).
 */
const PHONE_TAB_IDS: readonly RailItemId[] = ['inbox', 'plan', 'sessions', 'bots'];

export const PHONE_TABS: readonly RailEntry[] = PHONE_TAB_IDS.flatMap((id) => BY_ID.get(id) ?? []);

/** What the phone's tab bar has no room for, in the rail's default order: the phone's menu. */
export const PHONE_MENU: readonly RailEntry[] = RAIL.filter(
  (entry) => !PHONE_TAB_IDS.includes(entry.id),
);

/** Whether an item shows at all: the Inbox and Artifacts each wait for their flag. */
export function railItemShown(
  id: RailItemId,
  flags: { inboxOn: boolean; artifactsOn: boolean },
): boolean {
  if (id === 'inbox') return flags.inboxOn;
  if (id === 'artifacts') return flags.artifactsOn;
  return true;
}
