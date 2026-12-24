import { accountStorage } from '@oppenheimer/frontend-core';
/**
 * Plan's sidebar views by id, in the order a reader who never dragged one
 * sees them, and the reader's own order as this device keeps it. The Inbox was the first until it became a page of
 * its own: an order stored then still names it, and reads without it.
 * Artifacts comes last because it joined last, when it left the rail: an
 * order stored before then gets it at the end, where a new view goes.
 */
export const PLAN_NAV_IDS = [
  'tasks',
  'todo',
  'milestones',
  'calendar',
  'projects',
  'artifacts',
] as const;

export type PlanNavId = (typeof PLAN_NAV_IDS)[number];

export const PLAN_NAV_ORDER_KEY = 'oppenheimer.plan.nav.order';

const IDS = new Set<string>(PLAN_NAV_IDS);

export function isPlanNavId(value: unknown): value is PlanNavId {
  return typeof value === 'string' && IDS.has(value);
}

/**
 * The reader's own order: every view once, the stored ones in their stored
 * place, then any this build added since in their default place. Unknown
 * ids and repeats are dropped; anything unreadable is the default order.
 */
export function storedPlanNavOrder(): PlanNavId[] {
  let stored: unknown;
  try {
    stored = JSON.parse(accountStorage.getItem(PLAN_NAV_ORDER_KEY) ?? '[]');
  } catch {
    // Storage switched off, or something from an older shape: the default order.
    stored = [];
  }
  const kept = new Set<PlanNavId>(Array.isArray(stored) ? stored.filter(isPlanNavId) : []);
  return [...kept, ...PLAN_NAV_IDS.filter((id) => !kept.has(id))];
}

/** Where each view lives. */
export const PLAN_VIEW_PATHS = {
  tasks: '/plan',
  todo: '/plan/todo',
  milestones: '/plan/milestones',
  calendar: '/plan/calendar',
  projects: '/plan/projects',
  artifacts: '/plan/artifacts',
} as const satisfies Record<PlanNavId, string>;

/** Whether a view shows at all: Artifacts waits for its flag. */
export function planViewShown(id: PlanNavId, flags: { artifactsOn: boolean }): boolean {
  return id !== 'artifacts' || flags.artifactsOn;
}

/**
 * Where Plan opens: the first view in the reader's order that shows, so a
 * reader who dragged Calendar first lands on the calendar; the board for a
 * reader who never dragged one.
 */
export function planLanding(flags: { artifactsOn: boolean }): (typeof PLAN_VIEW_PATHS)[PlanNavId] {
  const first = storedPlanNavOrder().find((id) => planViewShown(id, flags));
  return PLAN_VIEW_PATHS[first ?? 'tasks'];
}

export function rememberPlanNavOrder(order: readonly PlanNavId[]) {
  try {
    accountStorage.setItem(PLAN_NAV_ORDER_KEY, JSON.stringify(order));
  } catch {
    // Private browsing or a full quota: the order holds until the page reloads.
  }
}
