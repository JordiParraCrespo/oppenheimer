'use client';

import type {
  PullRequestAnalyticsRange,
  PullRequestQueueName,
} from '../modules/pull-requests/pull-request.entity';

/**
 * Query key factory for pull request reads: the Inbox's queues, the watched
 * repositories and GitHub analytics. Everything sits under one root because a
 * merge or a watch can move a pull request between the queue's scopes and
 * change the analytics at once.
 *
 * ```
 * ['pullRequests', 'queue', scope]
 * ['pullRequests', 'repositories', 'watched']
 * ['pullRequests', 'repositories', 'search', q]
 * ['pullRequests', 'analytics', range, timeZone, day]
 * ```
 */
export const pullRequestsKeys = {
  all: ['pullRequests'] as const,
  queues: () => [...pullRequestsKeys.all, 'queue'] as const,
  queue: (scope: PullRequestQueueName) => [...pullRequestsKeys.queues(), scope] as const,
  repositories: () => [...pullRequestsKeys.all, 'repositories'] as const,
  /** The watched ones, a page at a time: Settings → Watched repositories, and its count. */
  watchedRepositories: () => [...pullRequestsKeys.repositories(), 'watched'] as const,
  repositorySearches: () => [...pullRequestsKeys.repositories(), 'search'] as const,
  /** The picker's first matches for what was typed, watched or not. */
  repositorySearch: (q: string) => [...pullRequestsKeys.repositorySearches(), q] as const,
  analytics: () => [...pullRequestsKeys.all, 'analytics'] as const,
  analyticsRange: (
    range: PullRequestAnalyticsRange,
    timeZone: string,
    day: string,
    projectId?: string,
  ) => [...pullRequestsKeys.analytics(), range, timeZone, day, projectId ?? 'all'] as const,
};
