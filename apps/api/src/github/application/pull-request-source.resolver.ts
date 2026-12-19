import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { CacheService } from '@oppenheimer/backend-cache';
import { GITHUB_PULLS } from '../github.di-tokens';
import type {
  GithubCredential,
  GithubOpenPullRequest,
  GithubPart,
  GithubPullRequestDetail,
  GithubPullRequestSummary,
  GithubPullsPort,
  GithubRefusal,
} from '../infrastructure/github-pulls.port';
import { GithubAccessResolver } from './github-access.resolver';
import type { Part, PullRequestSnapshot, WorkspaceRepository } from './pull-request-access.port';
import {
  listingKey,
  OPEN_TTL_SECONDS,
  openListingKeys,
  refusalOf,
} from './pull-request-cache.policy';

/** A read GitHub refused, with the refusal it gave. */
export type Refused = { ok: false; refusal: GithubRefusal };

/**
 * A repository's open pull requests as far as one read answers them: the ones
 * it gave whole, the ones still to fill, and the detail already read for each
 * of those where there is one.
 */
export interface OpenPullRequestsRead {
  ok: true;
  credential: GithubCredential;
  whole: PullRequestSnapshot[];
  unfilled: GithubPullRequestSummary[];
  known: Map<number, GithubPullRequestDetail>;
}

/**
 * One stretch of a walk over every open pull request, and where the walk
 * resumes: `g:<cursor>` on the GraphQL read, `r:<page>` on the REST listing,
 * null once the listing ended in this stretch.
 */
export interface OpenPullRequestsStretch extends OpenPullRequestsRead {
  next: string | null;
}

/** How many pages one stretch of the walk reads: 500 pull requests on GraphQL, 1,000 on REST. */
export const WALK_PAGES = 10;

/**
 * Where a repository's pull requests come from before anything is filled: the
 * one GraphQL read of the open ones, the REST listing it falls back to, and
 * the REST listing the closed ones always come from. Each answer is cached
 * briefly as GitHub gave it, under the credential's cache scope.
 */
@Injectable()
export class PullRequestSourceResolver {
  private readonly logger = new Logger(PullRequestSourceResolver.name);

  constructor(
    @Inject(GITHUB_PULLS)
    private readonly pulls: GithubPullsPort,
    private readonly cache: CacheService,
    private readonly access: GithubAccessResolver,
  ) {}

  /**
   * The GraphQL read is the source; one it fails for any reason but a rate
   * limit falls back to the REST listing, which leaves every pull request to
   * fill. A rate limit is GitHub saying "not now": asking REST instead would
   * spend the same budget on the same refusal.
   */
  async open(
    scope: AccessScope,
    repository: WorkspaceRepository,
  ): Promise<OpenPullRequestsRead | Refused> {
    let credential: GithubCredential;
    try {
      credential = await this.access.readCredential(scope, repository);
    } catch (error) {
      return { ok: false, refusal: refusalOf(error) };
    }
    try {
      const read = await this.cache.getOrSet(
        openListingKeys(credential, repository).graph,
        OPEN_TTL_SECONDS,
        () => this.pulls.listOpenPullRequests(credential, repository.fullName),
      );
      const whole: PullRequestSnapshot[] = [];
      const known = new Map<number, GithubPullRequestDetail>();
      for (const entry of read) {
        const snapshot = wholeSnapshot(repository, entry);
        if (snapshot) whole.push(snapshot);
        else known.set(entry.pull.number, entry.pull);
      }
      return { ok: true, credential, whole, unfilled: [...known.values()], known };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal === 'rate_limited') return { ok: false, refusal };
      // Logged, because a fallback that answers is otherwise invisible: a
      // GraphQL answer this module misreads would quietly cost the old fan-out.
      this.logger.warn(
        {
          message: 'The open pull requests read fell back to REST',
          repository: repository.fullName,
          refusal,
        },
        error instanceof Error ? error.stack : String(error),
      );
      // With the credential already resolved: asking for it again is a second
      // lookup the fallback does not need.
      const listing = await this.listWith(credential, repository, 'open', OPEN_TTL_SECONDS);
      if (!listing.ok) return listing;
      return { ok: true, credential, whole: [], unfilled: listing.pulls, known: new Map() };
    }
  }

  /**
   * A stretch of the walk over every open pull request, oldest first, from
   * `cursor` (null to start). Not cached: the walk is the stored queue's own
   * read and each stretch is read once. GraphQL failing for anything but a
   * rate limit falls back to REST from its first page, which only reads more;
   * a REST walk resumes a page early, so a pull request closed meanwhile,
   * which moves the rest one place up, cannot make one slip past it.
   */
  async walkOpen(
    scope: AccessScope,
    repository: WorkspaceRepository,
    cursor: string | null,
  ): Promise<OpenPullRequestsStretch | Refused> {
    let credential: GithubCredential;
    try {
      credential = await this.access.readCredential(scope, repository);
    } catch (error) {
      return { ok: false, refusal: refusalOf(error) };
    }
    const restPage = cursor?.startsWith('r:') ? Math.max(1, Number(cursor.slice(2)) - 1) : null;
    if (restPage === null) {
      try {
        const after = cursor?.startsWith('g:') ? cursor.slice(2) : null;
        const read = await this.pulls.walkOpenPullRequests(
          credential,
          repository.fullName,
          after,
          WALK_PAGES,
        );
        const whole: PullRequestSnapshot[] = [];
        const known = new Map<number, GithubPullRequestDetail>();
        for (const entry of read.pulls) {
          const snapshot = wholeSnapshot(repository, entry);
          if (snapshot) whole.push(snapshot);
          else known.set(entry.pull.number, entry.pull);
        }
        const next = read.next ? `g:${read.next}` : null;
        return { ok: true, credential, whole, unfilled: [...known.values()], known, next };
      } catch (error) {
        const refusal = refusalOf(error);
        if (refusal === 'rate_limited') return { ok: false, refusal };
        this.logger.warn(
          { message: 'The open pull requests walk fell back to REST', refusal },
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    try {
      const read = await this.pulls.walkOpenPullRequestListing(
        credential,
        repository.fullName,
        restPage ?? 1,
        WALK_PAGES,
      );
      const next = read.nextPage ? `r:${read.nextPage}` : null;
      return { ok: true, credential, whole: [], unfilled: read.pulls, known: new Map(), next };
    } catch (error) {
      return { ok: false, refusal: refusalOf(error) };
    }
  }

  /** The credential that reads a repository, or the refusal resolving it gave. */
  async credentialFor(
    scope: AccessScope,
    repository: WorkspaceRepository,
  ): Promise<{ ok: true; credential: GithubCredential } | Refused> {
    try {
      return { ok: true, credential: await this.access.readCredential(scope, repository) };
    } catch (error) {
      return { ok: false, refusal: refusalOf(error) };
    }
  }

  /** One repository's newest page of pull requests in a state, or the refusal GitHub gave. */
  async listing(
    scope: AccessScope,
    repository: WorkspaceRepository,
    state: 'open' | 'closed',
    ttlSeconds: number,
  ): Promise<
    { ok: true; credential: GithubCredential; pulls: GithubPullRequestSummary[] } | Refused
  > {
    let credential: GithubCredential;
    try {
      credential = await this.access.readCredential(scope, repository);
    } catch (error) {
      return { ok: false, refusal: refusalOf(error) };
    }
    const listing = await this.listWith(credential, repository, state, ttlSeconds);
    return listing.ok ? { ok: true, credential, pulls: listing.pulls } : listing;
  }

  /** The same with a credential already resolved for the repository. */
  private async listWith(
    credential: GithubCredential,
    repository: WorkspaceRepository,
    state: 'open' | 'closed',
    ttlSeconds: number,
  ): Promise<{ ok: true; pulls: GithubPullRequestSummary[] } | Refused> {
    try {
      const pulls = await this.cache.getOrSet(
        listingKey(credential, repository, state),
        ttlSeconds,
        () => this.pulls.listPullRequests(credential, repository.fullName, state, 1),
      );
      return { ok: true, pulls };
    } catch (error) {
      return { ok: false, refusal: refusalOf(error) };
    }
  }
}

/**
 * A pull request the one read answered whole, or null when a part ran past
 * its page: a part cut short is never shown as all of it.
 */
function wholeSnapshot(
  repository: WorkspaceRepository,
  entry: GithubOpenPullRequest,
): PullRequestSnapshot | null {
  const files = settled(entry.files);
  const checks = settled(entry.checks);
  const reviews = settled(entry.reviews);
  if (!files || !checks || !reviews) return null;
  return { repository, pull: entry.pull, files, checks, reviews };
}

function settled<T>(part: GithubPart<T>): Part<T> | null {
  return part.refusal === 'past_page' ? null : part;
}
