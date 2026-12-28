import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import type {
  OpenPullRequestStretch,
  WorkspaceRepository,
} from '../../github/application/pull-requests/pull-request-access.port';
import type { PullRequestListingPort } from '../../github/application/pull-requests/pull-request-listing.port';
import { PULL_REQUEST_LISTINGS } from '../../github/github.di-tokens';
import {
  isGivenUp,
  isReadFresh,
  isWalkListed,
  type PendingPull,
  pendingAfter,
  type RepositoryWalk,
  type StoredVersion,
  WALK_LISTED,
} from '../domain/pull-request-sync.policy';

/**
 * A pass's reads: what it wrote, what it listed, where the walk resumes, what
 * is left to read, and whether GitHub's rate limit stopped it.
 */
export type WalkPass = Omit<OpenPullRequestStretch, 'unfilled' | 'refused'> & {
  pending: PendingPull[];
  rateLimited: boolean;
};

/**
 * One pass of a repository's walk on one read budget. What the walk listed
 * and the budget left (`pending`) is filled first, by number, so no page is
 * listed twice to reach it; the next stretch is listed only once none is
 * left, so each listing page is read once a walk. A pull request is skipped
 * only when it was read at its listed version this walk or shortly before
 * (`isReadFresh`), because GitHub does not move `updated_at` when checks
 * finish or mergeability changes.
 */
@Injectable()
export class RepositoryWalkResolver {
  private readonly logger = new Logger(RepositoryWalkResolver.name);

  constructor(
    @Inject(PULL_REQUEST_LISTINGS)
    private readonly listings: PullRequestListingPort,
  ) {}

  /** `next` is where the walk resumes: `WALK_LISTED` once the listing has ended (or the walk's listed cursor, kept). */
  async pass(
    scope: AccessScope,
    repository: WorkspaceRepository,
    walk: RepositoryWalk & { startedAt: Date },
    stored: Map<number, StoredVersion>,
  ): Promise<WalkPass> {
    const isRead = (number: number, updatedAt: string) =>
      isReadFresh(stored.get(number), updatedAt, walk.startedAt);
    const budget = this.listings.readBudget();
    // One read since it was listed, by a webhook's refresh included, leaves.
    const held = { ...walk, pending: walk.pending.filter((p) => !isRead(p.number, p.updatedAt)) };
    const toRead = held.pending.filter((pull) => !isGivenUp(pull));
    if (toRead.length > 0 || isWalkListed(walk.cursor)) {
      const read = await this.listings.fillListed(scope, repository, toRead, budget);
      return this.after(held, { ...read, listed: [], next: walk.cursor }, repository);
    }
    // One given up on this walk is not read again when a stretch lists it.
    const givenUp = new Set(held.pending.map((pull) => pull.number));
    const read = await this.listings.walkOpenPullRequests(scope, repository, {
      cursor: walk.cursor,
      budget,
      isRead: (number, updatedAt) => givenUp.has(number) || isRead(number, updatedAt),
    });
    return this.after(held, { ...read, next: read.next ?? WALK_LISTED }, repository);
  }

  private after(
    walk: RepositoryWalk,
    { unfilled, refused, ...read }: OpenPullRequestStretch,
    repository: WorkspaceRepository,
  ): WalkPass {
    const left = pendingAfter(walk.pending, unfilled, refused);
    if (left.givenUp.length > 0) {
      this.logger.warn({
        message: 'Pull requests whose reads kept failing were given up on for this walk',
        githubRepoId: repository.githubRepoId,
        numbers: left.givenUp,
      });
    }
    // One given up on is stored as far as it was read, its gaps saying the rest;
    // one GitHub gave nothing of stays pending, given up (`pendingAfter`).
    const partly = refused.flatMap((pull) =>
      pull.snapshot && left.givenUp.includes(pull.number) ? [pull.snapshot] : [],
    );
    return {
      ...read,
      snapshots: [...read.snapshots, ...partly],
      pending: left.pending,
      rateLimited: left.rateLimited,
    };
  }
}
