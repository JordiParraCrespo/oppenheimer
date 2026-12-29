import { Injectable } from '@nestjs/common';
import type { PullRequestLane } from '@oppenheimer/shared';
import type { ReadGap } from '../../github/application/pull-requests/pull-request-access.port';
import { addressOf, installationIdOf } from '../../github/domain/repository-address.policy';
import { storedLaneReasonOf } from '../domain/pull-request-lane.policy';
import type { MergeBlocker, MergeFacts } from '../domain/pull-request-merge.policy';
import type { PullRequestOrmEntity } from './pull-request.orm-entity';
import type { StoredPullRequest } from './pull-request.repository.port';

/** The row the table holds, as the ORM writes it. */
export type PullRequestPersistence = Omit<PullRequestOrmEntity, 'id' | 'createdAt' | 'updatedAt'>;

/** A stored pull request of the queue, and the row the ORM holds it as. */
@Injectable()
export class PullRequestQueueMapper {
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
      laneReason: storedLaneReasonOf(row.laneReason, row),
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
}
