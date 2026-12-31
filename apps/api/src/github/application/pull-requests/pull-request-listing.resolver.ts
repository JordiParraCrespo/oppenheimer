import { Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import type { CacheKey } from '@oppenheimer/backend-cache';
import { Duration } from '@oppenheimer/backend-core';
import type { GithubRefusal } from '@oppenheimer/shared';
import { planClosedReads } from '../../domain/closed-read.policy';
import type {
  GithubCredential,
  GithubPullRequestDetail,
  GithubPullRequestSummary,
} from '../../infrastructure/github-pulls.port';
import type {
  ClosedPullRequestSnapshot,
  CountedPullRequest,
  ListedPull,
  OpenPullRequestFill,
  OpenPullRequestStretch,
  OpenRepositoryPulls,
  PullRequestRead,
  PullRequestSnapshot,
  ReadBudget,
  ReadGap,
  RepositoryPulls,
  WorkspaceRepository,
} from './pull-request-access.port';
import {
  closedSnapshotKey,
  OPEN_TTL_SECONDS,
  refusalOf,
  snapshotKey,
  ttlFor,
} from './pull-request-cache.policy';
import type { PullRequestListingPort } from './pull-request-listing.port';
import { PullRequestSnapshotResolver, partGaps } from './pull-request-snapshot.resolver';
import { PullRequestSourceResolver } from './pull-request-source.resolver';

/** A closed pull request no longer changes: its snapshot is kept for most of a day. */
const CLOSED_SNAPSHOT_TTL_SECONDS = Duration.hours(6).toSeconds();
/**
 * How many pull requests one read fills the parts of. The rest come back from
 * their listing alone — a row, its times and whose it is — and the next read
 * fills more, because a filled snapshot is cached and costs nothing to keep.
 *
 * Small on purpose. Each filled pull request is three or four requests that
 * GitHub's own pace spreads over a second or so, and they are what a reader
 * waits for: at twelve, a queue of thirteen took eleven seconds to answer
 * rows it already had. At five it answers in about two and is whole within a
 * few polls, which is the trade the reader wants.
 */
const SNAPSHOT_BUDGET = 5;
/** GitHub's page: Analytics lists one per repository, the newest closed. */
const PULLS_PER_PAGE = 100;

/**
 * The queue's and the figures' reads, on the page view's budget: which pull
 * requests there are comes from {@link PullRequestSourceResolver}, and each
 * one the budget allows is filled by {@link PullRequestSnapshotResolver}.
 * Both cache in Redis as GitHub's own answers (`CacheService`, JSON), never as
 * a mirror; the snapshots are read and kept through the second.
 */
@Injectable()
export class PullRequestListingResolver implements PullRequestListingPort {
  constructor(
    private readonly source: PullRequestSourceResolver,
    private readonly snapshots: PullRequestSnapshotResolver,
  ) {}

  /**
   * One budget, opened by the handler and passed to every read it makes. The
   * handler opens one per half of a view that reads two ways round (the
   * figures' open and closed halves), so neither can take the other's slots.
   */
  readBudget(): ReadBudget {
    let left = SNAPSHOT_BUDGET;
    return {
      reserve(wanted: number): number {
        const granted = Math.max(0, Math.min(wanted, left));
        left -= granted;
        return granted;
      },
    };
  }

  /**
   * One GraphQL read answers every open pull request with its paths, checks
   * and reviews, so the queue is whole on its first answer and spends no
   * budget. What that read could not fill (a part past its page), or every
   * pull request when the read fell back to REST, is filled the long way on
   * the budget, by the one flow both sources share.
   */
  async openPullRequests(
    scope: AccessScope,
    repository: WorkspaceRepository,
    budget: ReadBudget,
  ): Promise<OpenRepositoryPulls> {
    const read = await this.source.open(scope, repository);
    if (!read.ok) return refusedRepository(repository, read.refusal);
    await this.keepWhole(read.credential, repository, read.whole);
    const filled = await this.readMany(
      repository,
      read.unfilled,
      budget,
      (pull) => snapshotKey(read.credential, repository, pull.number, pull.updatedAt),
      (entry) =>
        this.snapshots.fill(
          read.credential,
          repository,
          entry.pull.number,
          read.known.get(entry.pull.number) ?? null,
          entry.key,
          OPEN_TTL_SECONDS,
        ),
    );
    return {
      repository,
      snapshots: [...read.whole, ...filled.snapshots],
      deferred: filled.deferred,
      gaps: [...read.whole.flatMap(partGaps), ...filled.gaps],
      listed: [
        ...read.whole.map((snapshot) => snapshot.pull.number),
        ...read.unfilled.map((pull) => pull.number),
      ],
      stoppedShort: read.whole.length + read.unfilled.length >= PULLS_PER_PAGE,
    };
  }

  async walkOpenPullRequests(
    scope: AccessScope,
    repository: WorkspaceRepository,
    input: {
      cursor: string | null;
      budget: ReadBudget;
      isRead: (number: number, updatedAt: string) => boolean;
    },
  ): Promise<OpenPullRequestStretch> {
    const read = await this.source.walkOpen(scope, repository, input.cursor);
    if (!read.ok) {
      return {
        ...refusedRepository(repository, read.refusal),
        unfilled: [],
        refused: [],
        next: null,
      };
    }
    await this.keepWhole(read.credential, repository, read.whole);
    const filled = await this.fillWith(
      read.credential,
      repository,
      read.unfilled.filter((pull) => !input.isRead(pull.number, pull.updatedAt)),
      input.budget,
      read.known,
    );
    return {
      repository,
      snapshots: [...read.whole, ...filled.snapshots],
      deferred: filled.deferred,
      unfilled: filled.unfilled,
      refused: filled.refused,
      gaps: [...read.whole.flatMap(partGaps), ...filled.gaps],
      listed: [
        ...read.whole.map((snapshot) => snapshot.pull.number),
        ...read.unfilled.map((pull) => pull.number),
      ],
      next: read.next,
    };
  }

  async fillListed(
    scope: AccessScope,
    repository: WorkspaceRepository,
    pulls: ListedPull[],
    budget: ReadBudget,
  ): Promise<OpenPullRequestFill> {
    const credential = await this.source.credentialFor(scope, repository);
    if (!credential.ok) {
      return { ...refusedRepository(repository, credential.refusal), unfilled: [], refused: [] };
    }
    return this.fillWith(credential.credential, repository, pulls, budget, new Map());
  }

  /** The open pull requests the budget reaches, read whole and cached; the rest come back unfilled. */
  private async fillWith(
    credential: GithubCredential,
    repository: WorkspaceRepository,
    pulls: ListedPull[],
    budget: ReadBudget,
    known: Map<number, GithubPullRequestDetail>,
  ): Promise<OpenPullRequestFill> {
    const filled = await this.readMany(
      repository,
      pulls,
      budget,
      (pull) => snapshotKey(credential, repository, pull.number, pull.updatedAt),
      (entry) =>
        this.snapshots.fill(
          credential,
          repository,
          entry.pull.number,
          known.get(entry.pull.number) ?? null,
          entry.key,
          OPEN_TTL_SECONDS,
        ),
    );
    const { left, refused, snapshots, ...pullsRead } = filled;
    const partly = snapshots.flatMap((snapshot) => {
      const refusal = retriedPart(snapshot);
      return refusal ? [{ ...listedOf(snapshot.pull), refusal, snapshot }] : [];
    });
    return {
      ...pullsRead,
      snapshots: snapshots.filter((snapshot) => retriedPart(snapshot) === null),
      unfilled: left.map(listedOf),
      refused: [...refused.map(({ pull, refusal }) => ({ ...listedOf(pull), refusal })), ...partly],
    };
  }

  async closedPullRequests(
    scope: AccessScope,
    repositories: WorkspaceRepository[],
    since: Date,
    limit: number,
    budget: ReadBudget,
  ): Promise<{
    pulls: RepositoryPulls<ClosedPullRequestSnapshot>[];
    counted: CountedPullRequest[];
    complete: boolean;
  }> {
    const listings = await Promise.all(
      repositories.map((repository) =>
        this.source.listing(scope, repository, 'closed', OPEN_TTL_SECONDS * 4),
      ),
    );
    const plan = planClosedReads(
      listings.map((listing) =>
        listing.ok
          ? { pulls: listing.pulls, full: listing.pulls.length >= PULLS_PER_PAGE }
          : { pulls: [], full: false },
      ),
      (pull) => pull.closedAt ?? pull.updatedAt,
      since,
      limit,
    );
    const pulls = await Promise.all(
      listings.map((listing, index) => {
        const repository = repositories[index] as WorkspaceRepository;
        return listing.ok
          ? this.closedSnapshotsOf(
              listing.credential,
              repository,
              plan.picks[index] ?? [],
              CLOSED_SNAPSHOT_TTL_SECONDS,
              budget,
            )
          : {
              repository,
              snapshots: [],
              deferred: 0,
              gaps: [{ what: 'repository' as const, refusal: listing.refusal }],
            };
      }),
    );
    // Every pull request the window holds, as its listing gave it. What a
    // figure counts and what the day chart draws are read from these, so a
    // pull request whose parts this view had no budget to fill is still
    // counted — the numbers are whole from the first read, and only the
    // medians and the lane mix deepen as later reads fill more.
    const counted = plan.picks.flatMap((picks, index) =>
      picks.map((pull) => ({
        ...pull,
        githubRepoId: (repositories[index] as WorkspaceRepository).githubRepoId,
      })),
    );
    return { pulls, counted, complete: plan.complete };
  }

  /**
   * The same for the closed pull requests the figures read. Their checks are
   * not read — nothing shows a closed pull request's checks, and they cost two
   * requests each — so these answer the shape that has no checks field, under
   * a cache key of their own, so opening one afterwards does not find a
   * snapshot with its checks missing.
   */
  private closedSnapshotsOf(
    credential: GithubCredential,
    repository: WorkspaceRepository,
    pulls: GithubPullRequestSummary[],
    ttlSeconds: number,
    budget: ReadBudget,
  ): Promise<RepositoryPulls<ClosedPullRequestSnapshot>> {
    return this.readMany(
      repository,
      pulls,
      budget,
      (pull) => closedSnapshotKey(credential, repository, pull.number, pull.updatedAt),
      (entry) =>
        this.snapshots.fillClosed(credential, repository, entry.pull.number, entry.key, ttlSeconds),
    );
  }

  /**
   * Keeps what the one read answered whole under the key each pull request's
   * own screen looks for, so opening one from the queue reads nothing but its
   * `updated_at`.
   */
  private async keepWhole(
    credential: GithubCredential,
    repository: WorkspaceRepository,
    whole: PullRequestSnapshot[],
  ): Promise<void> {
    await Promise.all(
      whole.map((snapshot) =>
        this.snapshots.keep(
          snapshotKey(credential, repository, snapshot.pull.number, snapshot.pull.updatedAt),
          snapshot,
          ttlFor(
            [snapshot.files.refusal, snapshot.checks.refusal, snapshot.reviews.refusal],
            OPEN_TTL_SECONDS,
          ),
        ),
      ),
    );
  }

  /**
   * One fill decision, made before any read begins.
   *
   * The cache is probed for every pull request first, because one already
   * filled costs no GitHub request and must not draw on the budget. What is
   * left is reserved in a single synchronous call, in listing order, and only
   * those are read. The rest are `deferred`: not rows, so nothing shows a
   * lane, a checks state or a blocker nobody read, and not read either
   * — paying a detail request per unfilled row on every reconciling
   * read of the repository was the fan-out this is here to stop.
   */
  private async readMany<TSnapshot extends PullRequestRead, TPull extends ListedPull>(
    repository: WorkspaceRepository,
    pulls: TPull[],
    budget: ReadBudget,
    keyOf: (pull: TPull) => CacheKey<TSnapshot>,
    fillOne: (entry: { pull: TPull; key: CacheKey<TSnapshot> }) => Promise<TSnapshot>,
  ): Promise<
    RepositoryPulls<TSnapshot> & {
      left: TPull[];
      refused: { pull: TPull; refusal: GithubRefusal }[];
    }
  > {
    const keyed = pulls.map((pull) => ({ pull, key: keyOf(pull) }));
    const probed = await this.snapshots.kept(keyed.map((entry) => entry.key));
    const hits: TSnapshot[] = [];
    const misses: { pull: TPull; key: CacheKey<TSnapshot> }[] = [];
    for (const [index, entry] of keyed.entries()) {
      const hit = probed[index];
      if (hit) hits.push(hit);
      else misses.push(entry);
    }
    const granted = budget.reserve(misses.length);
    const read = misses.slice(0, granted);
    const settled = await Promise.allSettled(read.map(fillOne));
    const snapshots = [
      ...hits,
      ...settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : [])),
    ];
    const refused = settled.flatMap((result, index) =>
      result.status === 'rejected'
        ? [{ pull: read[index].pull, refusal: refusalOf(result.reason) }]
        : [],
    );
    const gaps: ReadGap[] = refused.map(({ refusal }) => ({
      what: 'pull_requests' as const,
      refusal,
    }));
    gaps.push(...snapshots.flatMap(partGaps));
    const left = misses.slice(granted).map((entry) => entry.pull);
    return { repository, snapshots, deferred: left.length, gaps, left, refused };
  }
}

const listedOf = (pull: ListedPull): ListedPull => ({
  number: pull.number,
  updatedAt: pull.updatedAt,
});

/**
 * The refusal a snapshot's parts make it worth reading again for: GitHub's
 * rate limit before a failure, null when every part answered or was refused
 * for good. Stored as it is, such a snapshot would pass for read whole.
 */
function retriedPart(snapshot: PullRequestSnapshot): 'rate_limited' | 'failed' | null {
  const refusals = [snapshot.files.refusal, snapshot.checks.refusal, snapshot.reviews.refusal];
  if (refusals.includes('rate_limited')) return 'rate_limited';
  return refusals.includes('failed') ? 'failed' : null;
}

/** A refused listing: the repository's one gap, and no rows. */
function refusedRepository(
  repository: WorkspaceRepository,
  refusal: GithubRefusal,
): OpenRepositoryPulls {
  return {
    repository,
    snapshots: [],
    deferred: 0,
    gaps: [{ what: 'repository', refusal }],
    listed: [],
    stoppedShort: false,
  };
}
