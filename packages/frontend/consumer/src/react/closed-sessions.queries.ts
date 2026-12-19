'use client';

import { shareEntities } from '@oppenheimer/frontend-core/react';
import {
  type InfiniteData,
  keepPreviousData,
  useInfiniteQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { ClosedSessionsPage, SessionEntity, SessionSearch } from '../modules/sessions';
import { useConsumerApp } from './context';
import { loadMoreOf } from './load-more';
import { seedDetails } from './seed-details';
import { sessionsKeys } from './sessions.keys';

/**
 * The closed sessions, last activity first, a page at a time: the sidebar's
 * Deleted section, and with a settled `search` its search, which the API runs
 * over every closed session, not only the pages read. The live set is
 * `useSessions`, whole; these are not in it.
 *
 * `total` is the count the API gives with the first page; later pages are
 * read by cursor and uncounted. The answer on screen stays while the next
 * search is on its way (`searching`). A first read that fails is `failed`,
 * never an empty list; a later page that fails is `moreError` and keeps the
 * rows read. Nothing is asked while `enabled` is false.
 */
export function useClosedSessions(
  search: SessionSearch,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const query = useInfiniteQuery<
    ClosedSessionsPage,
    Error,
    InfiniteData<ClosedSessionsPage, string | null>,
    ReturnType<typeof sessionsKeys.closed>,
    string | null
  >({
    queryKey: sessionsKeys.closed(search),
    queryFn: async ({ pageParam }) => {
      const askedAt = Date.now();
      const page = await app.sessions.findClosedPage({
        ...(search.term ? { q: search.term, unassigned: search.unassigned } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      });
      seedDetails(queryClient, page.items, sessionsKeys.detail, askedAt);
      return page;
    },
    initialPageParam: null,
    getNextPageParam: (page) => page.nextCursor,
    placeholderData: keepPreviousData,
    // A refetch hands back the rows that did not change, so they do not redraw.
    structuralSharing: shareEntities,
    enabled,
  });
  return {
    ...loadMoreOf(query, idOf),
    /** Whether any answer is on screen, this search's or the one before it. */
    read: query.data !== undefined,
    /** The first page failed: there is nothing to draw but the failure. */
    failed: query.isLoadingError ? query.error : null,
    retry: () => void query.refetch(),
    /** The rows are the previous search's while this one is on its way. */
    searching: query.isPlaceholderData,
  };
}

const idOf = (session: SessionEntity) => session.id;
