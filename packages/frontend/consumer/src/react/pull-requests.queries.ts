'use client';

import { tabAccountId } from '@oppenheimer/frontend-core';
import {
  PERSIST_META,
  useQuery,
  useSuspenseQuery,
  withCacheOnSuccess,
} from '@oppenheimer/frontend-core/react';
import {
  type InfiniteData,
  keepPreviousData,
  type UseMutationOptions,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  useSuspenseInfiniteQuery,
} from '@tanstack/react-query';
import type {
  MergeMethod,
  PullRequestAddress,
  PullRequestAnalytics,
  PullRequestAnalyticsRange,
  PullRequestQueue,
  PullRequestQueueName,
  RepositoryPage,
  WatchedRepository,
} from '../modules/pull-requests/pull-request.entity';
import { useConsumerApp } from './context';
import { usePollWhile } from './live-poll';
import { loadMoreOf, nextPageOf } from './load-more';
import { pullRequestsKeys } from './pull-requests.keys';

/**
 * One scope's whole queue, polling while a watched repository is still being
 * read from GitHub (`syncing`): the key, the fetch and the poll, for the
 * Inbox, which reads two scopes.
 */
export function usePullRequestQueueQuery(scope: PullRequestQueueName) {
  const app = useConsumerApp();
  return {
    queryKey: pullRequestsKeys.queue(scope),
    queryFn: () => app.pullRequests.queue(scope),
    ...usePollWhile<PullRequestQueue>(
      'pullRequestsSyncing',
      pullRequestsKeys.queue(scope),
      (data) => data?.syncing === true,
    ),
  };
}

/** Settings' page of watched repositories: Load more reads the rest. */
const WATCHED_PAGE_SIZE = 25;

/** The picker's first matches: past them, the reader types more. */
const SEARCH_LIMIT = 20;

function useWatchedOptions() {
  const app = useConsumerApp();
  return {
    queryKey: pullRequestsKeys.watchedRepositories(),
    queryFn: ({ pageParam }: { pageParam: number }) =>
      app.pullRequests.repositories({ watching: true, page: pageParam, limit: WATCHED_PAGE_SIZE }),
    initialPageParam: 1,
    getNextPageParam: nextPageOf,
  };
}

/**
 * The repositories the caller watches, by name, a page at a time under a
 * Suspense `QueryState`: `rows` are the ones read, `total` how many they
 * watch in all (`LoadMore`).
 */
export function useSuspenseWatchedRepositories() {
  const query = useSuspenseInfiniteQuery<
    RepositoryPage,
    Error,
    InfiniteData<RepositoryPage, number>,
    ReturnType<typeof pullRequestsKeys.watchedRepositories>,
    number
  >(useWatchedOptions());
  return loadMoreOf(
    query,
    (repository: WatchedRepository) => `${repository.installationId}:${repository.githubRepoId}`,
  );
}

/**
 * How many repositories the caller watches, from the API's total on the same
 * read Settings lists them with; undefined until it answers.
 */
export function useWatchedRepositoryCount() {
  return useInfiniteQuery<
    RepositoryPage,
    Error,
    number,
    ReturnType<typeof pullRequestsKeys.watchedRepositories>,
    number
  >({ ...useWatchedOptions(), select: (data) => data.pages[0]?.total ?? 0 });
}

/**
 * The picker's repositories for what the reader typed (`q`, settled),
 * watched or not, by name: the first {@link SEARCH_LIMIT} and how many match
 * in all. The answer on screen stays while the next search is on its way.
 */
export function useRepositorySearch(q: string) {
  const app = useConsumerApp();
  return useQuery<RepositoryPage, Error>({
    queryKey: pullRequestsKeys.repositorySearch(q),
    queryFn: () => app.pullRequests.repositories({ ...(q ? { q } : {}), limit: SEARCH_LIMIT }),
    placeholderData: keepPreviousData,
  });
}

/**
 * The review period's numbers. The one read of this feature that is kept in
 * the browser's cache, and it says so here: the queue and the details hold
 * private repositories' code — titles, branches, file paths — while these are
 * counts, medians, a lane mix and dates that name nothing. A project narrows
 * them by its id, which names nothing either, and adds two counts. Reading
 * them from storage is what spares the page a skeleton on every visit.
 */
export function useSuspensePullRequestAnalytics(
  range: PullRequestAnalyticsRange,
  /** The reader's zone: where `today` starts. */
  timeZone: string,
  /**
   * The reader's calendar day (`YYYY-MM-DD` in that zone). Every range ends
   * on it, so a page left open past midnight asks again rather than showing
   * yesterday's answer from the cache.
   */
  day: string,
  /** Only the watched repositories this project holds; every one when absent. */
  projectId?: string,
) {
  const app = useConsumerApp();
  return useSuspenseQuery<PullRequestAnalytics, Error>({
    queryKey: pullRequestsKeys.analyticsRange(range, timeZone, day, projectId),
    queryFn: () => app.pullRequests.analytics(range, timeZone, projectId),
    meta: PERSIST_META,
  });
}

function useInvalidatePullRequests() {
  const queryClient = useQueryClient();
  // One root covers the queue, the details and the period's numbers alike:
  // watching a repository changes all of them.
  return () => queryClient.invalidateQueries({ queryKey: pullRequestsKeys.all });
}

export interface SetRepositoryWatchVariables {
  repository: Pick<WatchedRepository, 'installationId' | 'githubRepoId'>;
  watching: boolean;
}

/** Each account's last watch write still running, by repository; the next one waits for it. */
const watchWrites = new Map<string, Promise<void>>();

/**
 * Send a repository's watch write once the one before it has answered, across
 * every hook on the page: a watch then an unwatch reach the API in the order
 * they were clicked, so the last click is the one it keeps.
 *
 * A write belongs to the account it was clicked as: once the tab switches, one
 * still waiting is not sent, because it would be asked as the next account.
 */
function inTurn(
  { installationId, githubRepoId }: SetRepositoryWatchVariables['repository'],
  write: () => Promise<void>,
): Promise<void> {
  const account = tabAccountId();
  const key = `${account}:${installationId}:${githubRepoId}`;
  const send = () => (tabAccountId() === account ? write() : undefined);
  const before = watchWrites.get(key);
  const turn = before ? before.then(send, send) : write();
  watchWrites.set(key, turn);
  const leave = () => {
    if (watchWrites.get(key) === turn) watchWrites.delete(key);
  };
  turn.then(leave, leave);
  return turn;
}

/**
 * Watching moves a repository's pull requests in or out of the Watching scope
 * and the analytics. One repository's writes go one at a time, in the order
 * asked; different repositories do not wait for each other.
 */
export function useSetRepositoryWatch(
  options?: UseMutationOptions<void, Error, SetRepositoryWatchVariables>,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const invalidate = useInvalidatePullRequests();
  return useMutation({
    mutationFn: ({ repository, watching }: SetRepositoryWatchVariables) =>
      inTurn(repository, () => app.pullRequests.setWatching(repository, watching)),
    ...withCacheOnSuccess(options, (_data, { repository, watching }) => {
      // What the API took goes on the picker's rows before the re-read: if the
      // next write is refused, or the re-read fails, the row falls back to it.
      queryClient.setQueriesData<RepositoryPage>(
        { queryKey: pullRequestsKeys.repositorySearches() },
        (page) =>
          page && {
            ...page,
            items: page.items.map((row) =>
              row.installationId === repository.installationId &&
              row.githubRepoId === repository.githubRepoId
                ? { ...row, watching }
                : row,
            ),
          },
      );
      return invalidate();
    }),
  });
}

export interface MergePullRequestVariables {
  address: PullRequestAddress;
  method?: MergeMethod;
}

/** Merges in the caller's name. GitHub refusing it (`GITHUB_014`) is an answer: it waits. */
export function useMergePullRequest(
  options?: UseMutationOptions<void, Error, MergePullRequestVariables>,
) {
  const app = useConsumerApp();
  const invalidate = useInvalidatePullRequests();
  return useMutation({
    mutationFn: ({ address, method }: MergePullRequestVariables) =>
      app.pullRequests.merge(address, method),
    ...withCacheOnSuccess(options, invalidate),
  });
}
