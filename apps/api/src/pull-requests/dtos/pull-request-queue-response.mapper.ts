import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import {
  PULL_REQUEST_LANES,
  PULL_REQUEST_SCOPES,
  type PullRequestScope,
} from '@oppenheimer/shared';
import type { ReadGap } from '../../github/application/pull-requests/pull-request-access.port';
import { installationIdOf } from '../../github/domain/repository-address.policy';
import type {
  PullRequestQueueFilter,
  PullRequestQueuePage,
  PullRequestTally,
  RepositorySyncState,
  StoredPullRequest,
} from '../database/pull-request.repository.port';
import { authorKindOf, waitingSecondsOf } from '../domain/pull-request-merge.policy';
import type {
  PullRequestQueueResponseDto,
  PullRequestRowDto,
  UnreadableRepositoryDto,
} from './pull-request.response.dto';

function countBy<K extends string>(keys: readonly K[], of: (key: K) => number): Record<K, number> {
  return Object.fromEntries(keys.map((key) => [key, of(key)])) as Record<K, number>;
}

/** A page of the stored queue as the Pull requests area answers it. */
@Injectable()
export class PullRequestQueueResponseMapper {
  toRow(pull: StoredPullRequest, scope: PullRequestScope, now: Date): PullRequestRowDto {
    const checksGap = pull.gaps.find((gap) => gap.what === 'checks');
    return {
      installationId: installationIdOf(pull.address),
      githubRepoId: pull.address.githubRepoId,
      repository: pull.repository,
      number: pull.number,
      title: pull.title,
      author: pull.authorLogin,
      authorKind: authorKindOf(pull.headRef),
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
      waitingSeconds: waitingSecondsOf(pull.openedAt, now),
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
      oldestWaitingSeconds: oldest === null ? null : waitingSecondsOf(oldest, now),
      viewerLogin: filter.viewerLogin,
      unreadable: this.unreadableOf(page.gaps, input.syncs),
      ...freshness,
    };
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
