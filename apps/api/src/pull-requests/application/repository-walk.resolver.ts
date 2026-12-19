import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import type {
  OpenPullRequestStretch,
  WorkspaceRepository,
} from '../../github/application/pull-request-access.port';
import type { PullRequestListingPort } from '../../github/application/pull-request-listing.port';
import { PULL_REQUEST_LISTINGS } from '../../github/github.di-tokens';
import {
  isReadInWalk,
  type RepositoryWalk,
  type StoredVersion,
  WALK_LISTED,
} from '../domain/pull-request-sync.policy';

/**
 * One pass of a repository's walk on one read budget. What the walk listed
 * and the budget left (`pending`) is filled first, by number, so no page is
 * listed twice to reach it; the next stretch is listed only once none is
 * left, so each listing page is read once a walk. A pull request is skipped
 * only when this walk already read it at its listed version: each walk reads
 * everything again, because GitHub does not move `updated_at` when checks
 * finish or mergeability changes.
 */
@Injectable()
export class RepositoryWalkResolver {
  constructor(
    @Inject(PULL_REQUEST_LISTINGS)
    private readonly listings: PullRequestListingPort,
  ) {}

  /** `next` is where the walk resumes: `WALK_LISTED` once the listing has ended. */
  async pass(
    scope: AccessScope,
    repository: WorkspaceRepository,
    walk: RepositoryWalk & { startedAt: Date },
    stored: Map<number, StoredVersion>,
  ): Promise<OpenPullRequestStretch> {
    const isRead = (number: number, updatedAt: string) =>
      isReadInWalk(stored.get(number), updatedAt, walk.startedAt);
    const budget = this.listings.readBudget();
    const pending = walk.pending.filter((pull) => !isRead(pull.number, pull.updatedAt));
    if (pending.length > 0 || walk.cursor === WALK_LISTED) {
      const read = await this.listings.fillListed(scope, repository, pending, budget);
      return { ...read, listed: [], next: walk.cursor };
    }
    const read = await this.listings.walkOpenPullRequests(scope, repository, {
      cursor: walk.cursor,
      budget,
      isRead,
    });
    return { ...read, next: read.next ?? WALK_LISTED };
  }
}
