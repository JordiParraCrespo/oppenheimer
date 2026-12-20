import {
  heyApiSdk,
  type PullRequestAnalyticsResponseDto,
  type PullRequestQueueResponseDto,
  type PullRequestRowDto,
} from '@oppenheimer/api-client';
import { callApi } from '@oppenheimer/frontend-core';
import { injectable } from 'inversify';
import {
  type LaneReason,
  type MergeMethod,
  type PullRequestAddress,
  type PullRequestAnalytics,
  type PullRequestAnalyticsRange,
  PullRequestEntity,
  type PullRequestQueue,
  type PullRequestQueueName,
  type RepositoriesFilter,
  type RepositoryPage,
  sourceOf,
  type WatchedRepository,
} from './pull-request.entity';
import { PullRequestsErrors } from './pull-requests.errors';

function laneReasonOf(dto: PullRequestRowDto['laneReason']): LaneReason {
  const lines = dto.lines ?? 0;
  const files = dto.files ?? 0;
  switch (dto.code) {
    case 'risky_path':
      return { code: 'risky_path', path: dto.path ?? '' };
    case 'large_change':
      return { code: 'large_change', lines };
    case 'docs_tests_config':
      return { code: 'docs_tests_config', files };
    case 'small_change':
      return { code: 'small_change', lines, files };
    case 'files_unread':
      return { code: 'files_unread', lines };
    default:
      return { code: 'medium_change', lines, files };
  }
}

function toEntity(dto: PullRequestRowDto): PullRequestEntity {
  return new PullRequestEntity({
    installationId: sourceOf(dto.installationId),
    githubRepoId: dto.githubRepoId,
    repository: dto.repository,
    number: dto.number,
    title: dto.title,
    author: dto.author,
    authorKind: dto.authorKind,
    headRef: dto.headRef,
    scope: dto.scope,
    lane: dto.lane,
    laneReason: laneReasonOf(dto.laneReason),
    additions: dto.additions,
    deletions: dto.deletions,
    checks: dto.checks,
    mergeable: dto.mergeable,
    blocker: dto.blocker ?? null,
    waitingSeconds: dto.waitingSeconds,
    draft: dto.draft,
    htmlUrl: dto.htmlUrl,
    checksRefusal: dto.checksRefusal,
    unread: dto.unread,
    headSha: dto.headSha,
    openedAt: new Date(Math.floor(Date.now() / 1000) * 1000 - dto.waitingSeconds * 1000),
  });
}

function toQueue(dto: PullRequestQueueResponseDto): PullRequestQueue {
  return {
    items: dto.items.map(toEntity),
    scopes: dto.scopes,
    lanes: dto.lanes,
    readyToMerge: dto.readyToMerge,
    withConflicts: dto.withConflicts,
    oldestWaitingSeconds: dto.oldestWaitingSeconds ?? null,
    viewerLogin: dto.viewerLogin ?? null,
    filling: dto.filling,
    unreadable: dto.unreadable,
  };
}

function toAnalytics(dto: PullRequestAnalyticsResponseDto): PullRequestAnalytics {
  const median = (m: { value?: number | null; previous?: number | null }) => ({
    value: m.value ?? null,
    previous: m.previous ?? null,
  });
  return {
    range: dto.range,
    complete: dto.complete,
    unreadable: dto.unreadable,
    from: dto.from,
    to: dto.to,
    created: dto.created,
    merged: dto.merged,
    reviewedByYou: dto.reviewedByYou,
    waitForReview: median(dto.waitForReview),
    waitForReviewAgents: median(dto.waitForReviewAgents),
    waitForReviewPeople: median(dto.waitForReviewPeople),
    timeToMerge: median(dto.timeToMerge),
    days: dto.days,
    bucket: dto.bucket,
    lanes: dto.lanes,
    waiting: dto.waiting.map((row) => ({
      reason: row.reason as PullRequestAnalytics['waiting'][number]['reason'],
      value: row.value,
      medianHours: row.medianHours ?? null,
    })),
    project: dto.project ?? null,
    ci: {
      diagnosed: dto.ci.diagnosed,
      flaky: dto.ci.flaky,
      flakyShare: dto.ci.flakyShare ?? null,
      checks: dto.ci.checks,
      checkCount: dto.ci.checkCount,
      relations: dto.ci.relations,
      latest: dto.ci.latest.map((finding) => ({
        installationId: sourceOf(finding.installationId),
        githubRepoId: finding.githubRepoId,
        number: finding.number,
        repository: finding.repository,
        check: finding.check,
        rootCause: finding.rootCause,
        flake: finding.flake,
        relation: finding.relation,
        createdAt: finding.createdAt,
      })),
    },
    agentFunnel: { ...dto.agentFunnel, mergedShare: dto.agentFunnel.mergedShare ?? null },
    reviewSessions: {
      started: dto.reviewSessions.started,
      finished: dto.reviewSessions.finished,
      open: dto.reviewSessions.open,
      medianHours: dto.reviewSessions.medianHours ?? null,
      p75Hours: dto.reviewSessions.p75Hours ?? null,
      latest: dto.reviewSessions.latest.map((review) => ({
        sessionId: review.sessionId,
        installationId: review.installationId,
        githubRepoId: review.githubRepoId,
        number: review.number,
        repository: review.repository,
        title: review.title,
        createdAt: review.createdAt,
        hours: review.hours ?? null,
      })),
    },
  };
}

/**
 * Pull request reads and writes: the Inbox's queues and merge, the watched
 * repositories and GitHub analytics. Everything is GitHub's, read live by the
 * API: a merge is made with the caller's own GitHub token, so it lands in
 * GitHub as that person.
 */
@injectable()
export class PullRequestsRepository {
  queue(scope: PullRequestQueueName): Promise<PullRequestQueue> {
    return callApi(PullRequestsErrors.FETCH_QUEUE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findPullRequests({ query: { scope } }));
      return toQueue(data);
    });
  }

  merge(address: PullRequestAddress, method: MergeMethod = 'squash'): Promise<void> {
    return callApi(PullRequestsErrors.MERGE_FAILED, async (api) => {
      await api.result(heyApiSdk.mergePullRequest({ path: address, body: { method } }));
    });
  }

  /**
   * One page of the repositories the installations and the caller's tokens
   * reach, by full name: the watched ones, the others or both, under a search.
   */
  repositories(filter: RepositoriesFilter = {}): Promise<RepositoryPage> {
    return callApi(PullRequestsErrors.FETCH_REPOSITORIES_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findWatchedRepositories({
          query: {
            ...(filter.watching === undefined
              ? {}
              : { watching: String(filter.watching) as 'true' | 'false' }),
            ...(filter.q ? { q: filter.q } : {}),
            ...(filter.page ? { page: filter.page } : {}),
            ...(filter.limit ? { limit: filter.limit } : {}),
          },
        }),
      );
      return {
        items: data.data.map((repository) => ({
          installationId: sourceOf(repository.installationId),
          githubRepoId: repository.githubRepoId,
          fullName: repository.fullName,
          isPrivate: repository.private,
          watching: repository.watching,
        })),
        total: data.meta.total,
        page: data.meta.page,
        limit: data.meta.limit,
        pages: data.meta.totalPages,
      };
    });
  }

  setWatching(
    repository: Pick<WatchedRepository, 'installationId' | 'githubRepoId'>,
    watching: boolean,
  ): Promise<void> {
    return callApi(PullRequestsErrors.WATCH_FAILED, async (api) => {
      await api.result(
        heyApiSdk.setRepositoryWatch({
          path: {
            installationId: repository.installationId,
            githubRepoId: repository.githubRepoId,
          },
          body: { watching },
        }),
      );
    });
  }

  analytics(
    range: PullRequestAnalyticsRange,
    timeZone: string,
    projectId?: string,
  ): Promise<PullRequestAnalytics> {
    return callApi(PullRequestsErrors.FETCH_ANALYTICS_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findPullRequestAnalytics({ query: { range, timeZone, projectId } }),
      );
      return toAnalytics(data);
    });
  }
}
