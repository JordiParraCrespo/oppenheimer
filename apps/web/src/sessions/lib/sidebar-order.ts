import type { ProjectEntity, SessionEntity } from '@oppenheimer/frontend-consumer';
import { accountStorage } from '@oppenheimer/frontend-core';

/**
 * The reader's own order for the sidebar, kept on this device the way the
 * rail's is (`rail-order.ts`): the projects' ids in the order they were
 * dragged into, and the sessions' ids in one list across every project, so
 * a session keeps its place among its project's others wherever it moves.
 * Which project a session is in is the API's, not this.
 */
export interface SidebarOrder {
  projects: readonly string[];
  sessions: readonly string[];
}

export const SIDEBAR_ORDER_KEY = 'oppenheimer.sidebar.order';

const EMPTY: SidebarOrder = { projects: [], sessions: [] };

function ids(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((id): id is string => typeof id === 'string'))]
    : [];
}

/** Anything unreadable, or storage switched off, is no order: the API's. */
export function storedSidebarOrder(): SidebarOrder {
  try {
    const stored: unknown = JSON.parse(accountStorage.getItem(SIDEBAR_ORDER_KEY) ?? 'null');
    if (!stored || typeof stored !== 'object') return EMPTY;
    const { projects, sessions } = stored as Record<string, unknown>;
    return { projects: ids(projects), sessions: ids(sessions) };
  } catch {
    return EMPTY;
  }
}

export function rememberSidebarOrder(order: SidebarOrder) {
  try {
    accountStorage.setItem(SIDEBAR_ORDER_KEY, JSON.stringify(order));
  } catch {
    // Private browsing or a full quota: the order holds until the page reloads.
  }
}

/**
 * `items` in the stored order: the ones never placed first, in the order
 * they came (a project or a session made since the last drag lands on top,
 * where the reader looks for it), then the placed ones in their place.
 */
function inStoredOrder<T>(
  items: readonly T[],
  stored: readonly string[],
  idOf: (item: T) => string,
): T[] {
  const rank = new Map(stored.map((id, index) => [id, index]));
  const fresh = items.filter((item) => !rank.has(idOf(item)));
  const placed = items
    .filter((item) => rank.has(idOf(item)))
    .sort((a, b) => (rank.get(idOf(a)) ?? 0) - (rank.get(idOf(b)) ?? 0));
  return [...fresh, ...placed];
}

/**
 * The projects in the reader's order. Without one it is the API's, the
 * workspace's Unassigned project first.
 */
export function orderProjects(
  projects: readonly ProjectEntity[],
  stored: readonly string[],
): ProjectEntity[] {
  const defaults = [
    ...projects.filter((project) => project.isUnassigned),
    ...projects.filter((project) => !project.isUnassigned),
  ];
  return inStoredOrder(defaults, stored, (project) => project.id);
}

/** A project's sessions in the reader's order, from the order the sort gave them. */
export function orderSessions(
  sessions: readonly SessionEntity[],
  stored: readonly string[],
): SessionEntity[] {
  return inStoredOrder(sessions, stored, (session) => session.id);
}

/**
 * A drop's order of the ids it saw, with every stored id it did not see (a
 * session pinned above the projects, a project hidden from the sidebar) kept
 * just after the one it followed, so it comes back in its place.
 */
export function mergeOrder(dropped: readonly string[], stored: readonly string[]): string[] {
  const merged = [...dropped];
  const seen = new Set(dropped);
  let after: string | null = null;
  for (const id of stored) {
    if (seen.has(id)) {
      after = id;
      continue;
    }
    merged.splice(after === null ? 0 : merged.indexOf(after) + 1, 0, id);
    seen.add(id);
    after = id;
  }
  return merged;
}

/**
 * A drop's session order with every row it did not see (filtered out,
 * searched out, pinned, or in a project not drawn) kept in its place among
 * its own project's rows. `dropped` holds each drawn project's ids as the
 * drop left them, `projectIds` the drawn projects in order, and `whole`
 * every session the list draws with no filter, in the order the reader last
 * saw it. Each project is merged on its own, so a hidden row never anchors
 * to another project's row. `moved` is a session dropped in from another
 * project: it anchors nothing at the place it held before. Ids `stored`
 * holds and `whole` does not (a session hidden through the API) keep theirs.
 */
export function placeDrop({
  dropped,
  projectIds,
  whole,
  stored,
  moved,
}: {
  dropped: Readonly<Record<string, readonly string[]>>;
  projectIds: readonly string[];
  whole: readonly SessionEntity[];
  stored: readonly string[];
  moved?: string;
}): string[] {
  const projectOrder = [...new Set([...projectIds, ...whole.map((session) => session.projectId)])];
  const placed = projectOrder.flatMap((projectId) =>
    mergeOrder(
      dropped[projectId] ?? [],
      whole
        .filter((session) => session.projectId === projectId && session.id !== moved)
        .map((session) => session.id),
    ),
  );
  return mergeOrder(placed, stored);
}
