'use client';

import type { SessionSearch } from '../modules/sessions';

/**
 * A session's share sits beside `details()`, not under `detail(id)`: sharing
 * raises no `session.changed`, so a row's every change would refetch it for
 * nothing.
 */
export const sessionsKeys = {
  all: ['sessions'] as const,
  lists: () => [...sessionsKeys.all, 'list'] as const,
  list: () => [...sessionsKeys.lists()] as const,
  /**
   * The closed sessions, a page at a time, by search. Beside `lists()`, not
   * under it: they are pages, not the live set's rows, and every write that
   * patches `lists()` in place reads those as an array.
   */
  closedLists: () => [...sessionsKeys.all, 'closed'] as const,
  closed: (search: SessionSearch) =>
    [...sessionsKeys.closedLists(), search.term, search.unassigned] as const,
  details: () => [...sessionsKeys.all, 'detail'] as const,
  detail: (id: string | undefined) => [...sessionsKeys.details(), id] as const,
  /** Both reads of a session's start log, failed and not: what a retry drops. */
  starts: (id: string | undefined) => [...sessionsKeys.detail(id), 'start'] as const,
  start: (id: string | undefined, failed: boolean) =>
    [...sessionsKeys.starts(id), { failed }] as const,
  share: (id: string) => [...sessionsKeys.all, 'share', id] as const,
  shared: (slug: string | undefined) => [...sessionsKeys.all, 'shared', slug] as const,
  ports: (id: string) => [...sessionsKeys.all, 'ports', id] as const,
  windows: (id: string | undefined) => [...sessionsKeys.all, 'windows', id] as const,
  preview: (id: string, port: number, opened: number) =>
    [...sessionsKeys.all, 'preview', id, port, opened] as const,
};
