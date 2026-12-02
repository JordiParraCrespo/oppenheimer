import {
  AlarmClock,
  Bot,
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
 * fit there), its glyph, and its place in the phone's tab bar (`tab`). The
 * bar holds four, in a fixed order whatever the reader dragged: Inbox, Plan,
 * Sessions, Employees. The rest (Pull requests, Automations, Artifacts) are
 * the phone's menu, at the head of the sidebar sheet (`ConsoleMenu`). The
 * ids, routes and order are `rail-landing.ts`'s.
 */
const LOOK = {
  inbox: {
    lists: ['inbox'],
    labelKey: 'nav.inbox',
    shortLabelKey: 'nav.inbox',
    Icon: Inbox,
    tab: 1,
  },
  bots: {
    lists: ['bots'],
    labelKey: 'nav.employees',
    shortLabelKey: 'nav.employeesShort',
    Icon: Bot,
    tab: 4,
  },
  sessions: {
    lists: ['sessions'],
    labelKey: 'nav.sessions',
    shortLabelKey: 'nav.sessions',
    Icon: Terminal,
    tab: 3,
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
    tab: 2,
  },
  artifacts: {
    lists: ['artifacts'],
    labelKey: 'nav.artifacts',
    shortLabelKey: 'nav.artifacts',
    Icon: FileStack,
  },
} as const satisfies Record<
  RailItemId,
  {
    lists: readonly ConsoleList[];
    labelKey: string;
    shortLabelKey: string;
    Icon: unknown;
    tab?: 1 | 2 | 3 | 4;
  }
>;

const RAIL = RAIL_ROUTES.map((item) => ({ ...item, ...LOOK[item.id] }));

export type RailEntry = (typeof RAIL)[number];

const BY_ID = new Map<string, RailEntry>(RAIL.map((entry) => [entry.id, entry]));

export function railEntry(id: string): RailEntry | undefined {
  return BY_ID.get(id);
}

/** Where the item stands in the phone's tab bar, or `undefined` when the phone's menu holds it. */
function phoneTab(entry: RailEntry): number | undefined {
  return 'tab' in entry ? entry.tab : undefined;
}

/** The phone's tab bar, in its fixed order. */
export const PHONE_TABS: readonly RailEntry[] = RAIL.filter((entry) => phoneTab(entry)).sort(
  (a, b) => (phoneTab(a) ?? 0) - (phoneTab(b) ?? 0),
);

/** What the phone's tab bar has no room for, in the rail's default order: the phone's menu. */
export const PHONE_MENU: readonly RailEntry[] = RAIL.filter((entry) => !phoneTab(entry));
