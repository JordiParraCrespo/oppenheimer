import type { ApiCall } from '@oppenheimer/frontend-core/kernel';
import { PAGINATION } from '@oppenheimer/shared/constants';
import { readEveryPage } from '@oppenheimer/shared/paging';

/** A paged list's answer, as the generated client types it. */
interface ListPageBody<T> {
  data: T[];
  meta: { nextCursor: string | null };
}

/**
 * Every row of a list the console holds whole, walked by cursor at the largest
 * page the API allows; most fit in one. A page that fails fails the read: these
 * lists are looked things up in, so a part of one would draw what is missing
 * as not there. Called inside `callApi`, whose error it throws.
 */
export function readEvery<T extends { id: string }>(
  api: ApiCall,
  read: (query: {
    limit: number;
    cursor?: string;
  }) => Parameters<typeof api.body<ListPageBody<T>>>[0],
): Promise<T[]> {
  return readEveryPage({
    readPage: async (cursor?: string) => {
      const { data, meta } = await api.body(
        read({ limit: PAGINATION.MAX_LIMIT, ...(cursor ? { cursor } : {}) }),
        (body) => Array.isArray(body.data),
      );
      return { items: data, next: meta.nextCursor };
    },
    keyOf: (row) => row.id,
  });
}
