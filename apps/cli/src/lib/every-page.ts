import { PAGINATION } from '@oppenheimer/shared';
import { readEveryPage } from '@oppenheimer/shared/paging';
import type { ApiToken, Host, Installation, ListPage } from './api-types';
import type { ApiClient } from './client';

/**
 * Every row of a list the API pages by cursor, whole or not at all: a name is
 * looked up in it, and a script reads `--json` as the list, so a part of one
 * would answer that a host or a token does not exist.
 */
function every<T extends { id: string }>(
  client: ApiClient,
  path: string,
  query: Record<string, string | undefined> = {},
): Promise<T[]> {
  return readEveryPage({
    readPage: async (cursor?: string) => {
      const { data, meta } = await client.get<ListPage<T>>(path, {
        query: { ...query, limit: PAGINATION.MAX_LIMIT, cursor },
      });
      return { items: data, next: meta.nextCursor };
    },
    keyOf: (row) => row.id,
  });
}

/** The hosts the caller may use, newest first. */
export const everyHost = (client: ApiClient) => every<Host>(client, '/hosts/page');

/** The workspace's GitHub App installations, newest first. */
export const everyInstallation = (client: ApiClient) =>
  every<Installation>(client, '/installations/page');

/** The caller's API tokens, newest first: the ones that still work, or the spent ones too. */
export const everyToken = (client: ApiClient, { spent }: { spent: boolean }) =>
  every<ApiToken>(client, '/tokens/page', { state: spent ? undefined : 'usable' });
