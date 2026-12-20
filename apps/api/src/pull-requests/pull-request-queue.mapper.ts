import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import {
  PULL_REQUEST_LANES,
  PULL_REQUEST_SCOPES,
  type PullRequestLane,
  type PullRequestScope,
} from '@oppenheimer/shared';
import type { PullRequestSnapshot, ReadGap } from '../github/application/pull-request-access.port';
import { addressOf, installationIdOf } from '../github/domain/repository-address.policy';
import type { PullRequestOrmEntity } from './database/pull-request.orm-entity';
import type {
  PullRequestQueueFilter,
  PullRequestQueuePage,
  PullRequestTally,
  RepositorySyncState,
  StoredPullRequest,
} from './database/pull-request.repository.port';
import type { LaneReason } from './domain/pull-request-lane.policy';
import {
  isSessionBranch,
  type MergeBlocker,
  type MergeFacts,
} from './domain/pull-request-merge.policy';
import type {
  PullRequestQueueResponseDto,
  PullRequestRowDto,
  UnreadableRepositoryDto,
} from './dtos/pull-request.response.dto';
import { PullRequestMapper } from './pull-request.mapper';

/** The row the table holds, as the ORM writes it. */
export type PullRequestPersistence = Omit<PullRequestOrmEntity, 'id' | 'createdAt' | 'updatedAt'>;

/**
 * The stored queue's shapes: a GitHub snapshot as the row it is stored as,
 * the row as the ORM holds it, and a page of rows as the queue answers it.
 * Pure: no DI beyond the mapper whose row it stores, no I/O.
 */
@Injectable()
export class PullRequestQueueMapper {
  constructor(private readonly pulls: PullRequestMapper) {}

  /**
   * What a read of GitHub says of a pull request, with the lane, the blocker
   * and the gaps decided as the live row decides them, so the stored queue
   * and a pull request's own screen never sort one differently.
   */
  fromSnapshot(
    organizationId: string,
    snapshot: PullRequestSnapshot,
    syncedAt: Date,
  ): StoredPullRequest {
    const { pull, repository } = snapshot;
    const row = this.pulls.toRow(snapshot, null, syncedAt);
    const gaps: ReadGap[] = [];
    if (snapshot.files.refusal) gaps.push({ what: 'files', refusal: snapshot.files.refusal });
    if (snapshot.checks.refusal) gaps.push({ what: 'checks', refusal: snapshot.checks.refusal });
    if (snapshot.reviews.refusal) gaps.push({ what: 'reviews', refusal: snapshot.reviews.refusal });
    return {
      organizationId,
      address: addressOf(installationIdOf(repository), repository.githubRepoId),
      repository: repository.fullName,
      number: pull.number,
      title: pull.title,
      authorLogin: pull.authorLogin,
      headRef: pull.headRef,
      headSha: pull.headSha,
      draft: pull.draft,
      requestedReviewers: [...pull.requestedReviewers],
      lane: row.lane,
      laneReason: row.laneReason as LaneReason,
      additions: pull.additions,
      deletions: pull.deletions,
      checks: row.checks,
      blocker: row.blocker,
      mergeable: row.mergeable,
      gaps,
      htmlUrl: pull.htmlUrl,
      openedAt: new Date(pull.createdAt),
      githubUpdatedAt: new Date(pull.updatedAt),
      closedAt: pull.state === 'closed' || pull.merged ? syncedAt : null,
      syncedAt,
      readAt: syncedAt,
    };
  }

  toPersistence(stored: StoredPullRequest): PullRequestPersistence {
    return {
      organizationId: stored.organizationId,
      installationId: installationIdOf(stored.address),
      githubRepoId: String(stored.address.githubRepoId),
      repository: stored.repository,
      number: stored.number,
      title: stored.title,
      authorLogin: stored.authorLogin,
      headRef: stored.headRef,
      headSha: stored.headSha,
      draft: stored.draft,
      requestedReviewers: stored.requestedReviewers,
      lane: stored.lane,
      laneReason: { ...stored.laneReason },
      additions: stored.additions,
      deletions: stored.deletions,
      checks: stored.checks,
      blocker: stored.blocker,
      mergeable: stored.mergeable,
      gaps: stored.gaps.map((gap) => ({ what: gap.what, refusal: gap.refusal })),
      htmlUrl: stored.htmlUrl,
      openedAt: stored.openedAt,
      githubUpdatedAt: stored.githubUpdatedAt,
      closedAt: stored.closedAt,
      syncedAt: stored.syncedAt,
      readAt: stored.readAt,
    };
  }

  toDomain(row: PullRequestOrmEntity): StoredPullRequest {
    return {
      organizationId: row.organizationId,
      address: addressOf(row.installationId, Number(row.githubRepoId)),
      repository: row.repository,
      number: row.number,
      title: row.title,
      authorLogin: row.authorLogin,
      headRef: row.headRef,
      headSha: row.headSha,
      draft: row.draft,
      requestedReviewers: row.requestedReviewers,
      lane: row.lane as PullRequestLane,
      laneReason: row.laneReason as unknown as LaneReason,
      additions: row.additions,
      deletions: row.deletions,
      checks: row.checks as MergeFacts['checks'],
      blocker: row.blocker as MergeBlocker | null,
      mergeable: row.mergeable,
      gaps: row.gaps as ReadGap[],
      htmlUrl: row.htmlUrl,
      openedAt: row.openedAt,
      githubUpdatedAt: row.githubUpdatedAt,
      closedAt: row.closedAt,
      syncedAt: row.syncedAt,
      readAt: row.readAt,
    };
  }

  toRow(pull: StoredPullRequest, scope: PullRequestScope, now: Date): PullRequestRowDto {
    const checksGap = pull.gaps.find((gap) => gap.what === 'checks');
    return {
      installationId: installationIdOf(pull.address),
      githubRepoId: pull.address.githubRepoId,
      repository: pull.repository,
      number: pull.number,
      title: pull.title,
      author: pull.authorLogin,
      authorKind: isSessionBranch(pull.headRef) ? 'session' : 'person',
      headRef: pull.headRef,
      headSha: pull.headSha,
      scope,
      lane: pull.lane,
      laneReason: pull.laneReason,
      additions: pull.additions,
      deletions: pull.deletions,
      checks: pull.checks,
      checksRefusal: checksGap?.refusal ?? null,
      unread: pull.gaps.flatMap((gap) =>
        gap.what === 'files' || gap.what === 'reviews' ? [gap.what] : [],
      ),
      mergeable: pull.mergeable,
      blocker: pull.blocker,
      waitingSeconds: Math.max(0, Math.round((now.getTime() - pull.openedAt.getTime()) / 1000)),
      draft: pull.draft,
      htmlUrl: pull.htmlUrl,
    };
  }

  /**
   * One page of the queue. The scope counts are every scope's under the
   * search; the lane counts, what is ready and what conflicts are the asked
   * scope's, whatever lane the page narrows to, so the controls read the same
   * numbers on every page. A watched repository GitHub has not answered for
   * whole yet makes the queue `syncing`, never empty.
   */
  toQueue(input: {
    page: PullRequestQueuePage;
    syncs: RepositorySyncState[];
    filter: PullRequestQueueFilter;
    now: Date;
  }): PullRequestQueueResponseDto {
    const { page, filter, now } = input;
    const inQueue = page.tallies.filter(
      (tally) => filter.queue === 'all' || tally.scope === filter.queue,
    );
    const sum = (tallies: PullRequestTally[], of: (tally: PullRequestTally) => number) =>
      tallies.reduce((total, tally) => total + of(tally), 0);
    const oldest = inQueue.reduce<Date | null>(
      (min, tally) => (min === null || tally.oldestOpenedAt < min ? tally.oldestOpenedAt : min),
      null,
    );
    const freshness = this.freshnessOf(input.syncs, filter.githubRepoIds);
    return {
      data: page.rows.map((row) => this.toRow(row.pull, row.scope, now)),
      meta: toPageMeta({ count: page.total, page: filter.page, limit: filter.limit }),
      scopes: {
        all: sum(page.tallies, (tally) => tally.count),
        ...countBy(PULL_REQUEST_SCOPES, (scope) =>
          sum(
            page.tallies.filter((tally) => tally.scope === scope),
            (tally) => tally.count,
          ),
        ),
      },
      lanes: countBy(PULL_REQUEST_LANES, (lane) =>
        sum(
          inQueue.filter((tally) => tally.lane === lane),
          (tally) => tally.count,
        ),
      ),
      readyToMerge: sum(inQueue, (tally) => tally.ready),
      withConflicts: sum(inQueue, (tally) => tally.conflicts),
      oldestWaitingSeconds:
        oldest === null ? null : Math.max(0, Math.round((now.getTime() - oldest.getTime()) / 1000)),
      viewerLogin: filter.viewerLogin,
      unreadable: this.unreadableOf(page.gaps, input.syncs),
      ...freshness,
    };
  }

  /** The queue of a reader who watches nothing: nothing to sync, nothing to read. */
  toEmptyQueue(filter: Pick<PullRequestQueueFilter, 'page' | 'limit'>, viewerLogin: string | null) {
    return this.toQueue({
      page: { rows: [], total: 0, tallies: [], gaps: [] },
      syncs: [],
      filter: { ...filter, queue: 'all', githubRepoIds: [], viewerLogin },
      now: new Date(),
    });
  }

  /**
   * `syncing` while any watched repository has not been answered for whole
   * (no sync row yet counts as not answered); `syncedAt` is the least recent
   * answer of them all, so "updated n minutes ago" is never fresher than the
   * stalest repository.
   */
  private freshnessOf(
    syncs: RepositorySyncState[],
    githubRepoIds: number[],
  ): { syncing: boolean; syncedAt: string | null } {
    const byRepo = new Map(syncs.map((sync) => [sync.githubRepoId, sync.syncedAt]));
    const answered = githubRepoIds.map((id) => byRepo.get(id) ?? null);
    if (answered.some((at) => at === null)) return { syncing: true, syncedAt: null };
    const stalest = answered.reduce<Date | null>(
      (min, at) => (at !== null && (min === null || at < min) ? at : min),
      null,
    );
    return { syncing: false, syncedAt: stalest?.toISOString() ?? null };
  }

  /**
   * Once per part and refusal, as the live read reported them: the
   * repository's own refusal first, then a pull request GitHub listed whose
   * reads kept failing, which has no row to carry the gap.
   */
  private unreadableOf(gaps: ReadGap[], syncs: RepositorySyncState[]): UnreadableRepositoryDto[] {
    const entries = new Map<string, UnreadableRepositoryDto>();
    for (const sync of syncs) {
      if (sync.refusal) {
        entries.set(`repository|${sync.refusal}`, { what: 'repository', refusal: sync.refusal });
      }
    }
    if (syncs.some((sync) => sync.unread)) {
      entries.set('pull_requests|failed', { what: 'pull_requests', refusal: 'failed' });
    }
    for (const gap of gaps) entries.set(`${gap.what}|${gap.refusal}`, gap);
    return [...entries.values()];
  }
}

function countBy<K extends string>(keys: readonly K[], of: (key: K) => number): Record<K, number> {
  return Object.fromEntries(keys.map((key) => [key, of(key)])) as Record<K, number>;
}
