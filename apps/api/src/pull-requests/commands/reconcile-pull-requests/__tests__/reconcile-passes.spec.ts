import type { CacheService } from '@oppenheimer/backend-cache';
import { AppError } from '@oppenheimer/backend-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GithubAccessResolver } from '../../../../github/application/github-access.resolver';
import type { PullRequestDirectoryPort } from '../../../../github/application/pull-request-directory.port';
import { PullRequestListingResolver } from '../../../../github/application/pull-request-listing.resolver';
import type { PullRequestReadPort } from '../../../../github/application/pull-request-read.port';
import type { PullRequestSnapshotResolver } from '../../../../github/application/pull-request-snapshot.resolver';
import { PullRequestSourceResolver } from '../../../../github/application/pull-request-source.resolver';
import { GithubErrors } from '../../../../github/domain/github.errors';
import type { GithubPullsPort } from '../../../../github/infrastructure/github-pulls.port';
import {
  INSTALLATION,
  ORG,
  openSnapshot,
  REPO,
  repositoryOf,
  storedPull,
} from '../../../__tests__/stored-pull-request.spec-support';
import { RepositoryWalkResolver } from '../../../application/repository-walk.resolver';
import type {
  PullRequestRepositoryPort,
  StoredPullRequest,
} from '../../../database/pull-request.repository.port';
import type { WatchedRepositoryRepositoryPort } from '../../../database/watched-repository.repository.port';
import {
  IDLE_WALK,
  READ_FRESH_MS,
  type RepositoryWalk,
} from '../../../domain/pull-request-sync.policy';
import { PullRequestMapper } from '../../../pull-request.mapper';
import { PullRequestQueueMapper } from '../../../pull-request-queue.mapper';
import { RefreshPullRequestCommand } from '../../refresh-pull-request/refresh-pull-request.command';
import { RefreshPullRequestCommandHandler } from '../../refresh-pull-request/refresh-pull-request.command-handler';
import { ReconcilePullRequestsCommand } from '../reconcile-pull-requests.command';
import { ReconcilePullRequestsCommandHandler } from '../reconcile-pull-requests.command-handler';

/**
 * Passes of the reconcile over a repository GitHub's GraphQL read fails for,
 * so every pull request is listed through REST and filled the long way, five
 * a pass: through the real walk, listing, source and fill budget, with GitHub
 * and the table faked. What broke here: progress counted against the snapshot
 * cache, so the sixth was never stored; the stretch listed again on every
 * pass to reach the ones left to fill, ten pages a pass for as long as the
 * fills took; a pull request stored at its listed version never read again,
 * though GitHub leaves `updated_at` alone when checks finish or mergeability
 * changes; and every one read again each walk, which spent the shared bucket.
 */

/** A repository's walk and rows as the table keeps them, for one workspace. */
function storedTable() {
  const rows = new Map<number, StoredPullRequest>();
  let walk: RepositoryWalk = IDLE_WALK;
  let syncedAt: Date | null = null;
  let last: { refusal: string | null; dueAt: Date } | null = null;
  const port = {
    walkForSystem: vi.fn(async () => walk),
    storedVersionsForSystem: vi.fn(
      async () =>
        new Map(
          [...rows].map(([number, row]) => [
            number,
            {
              githubUpdatedAt: row.githubUpdatedAt,
              readAt: row.readAt,
              gapRefusals: row.gaps.map((gap) => gap.refusal),
            },
          ]),
        ),
    ),
    upsert: vi.fn(async (input: StoredPullRequest[]) => {
      for (const row of input) rows.set(row.number, row);
    }),
    reconcile: vi.fn(
      async (input: {
        rows: StoredPullRequest[];
        listed: number[];
        writtenAt: Date;
        sweepBefore: Date | null;
      }) => {
        for (const row of input.rows) rows.set(row.number, row);
        for (const number of input.listed) {
          const row = rows.get(number);
          if (row) rows.set(number, { ...row, syncedAt: input.writtenAt });
        }
        const sweepBefore = input.sweepBefore;
        if (!sweepBefore) return;
        for (const [number, row] of rows) if (row.syncedAt < sweepBefore) rows.delete(number);
      },
    ),
    recordSync: vi.fn(
      async (input: {
        syncedAt?: Date;
        walk: RepositoryWalk;
        refusal: string | null;
        dueAt: Date;
      }) => {
        walk = input.walk;
        last = { refusal: input.refusal, dueAt: input.dueAt };
        if (input.syncedAt) syncedAt = input.syncedAt;
      },
    ),
  };
  const reconcileSweeps = () =>
    port.reconcile.mock.calls.flatMap(([input]) => (input.sweepBefore ? [input.sweepBefore] : []));
  return {
    port,
    rows,
    syncedAt: () => syncedAt,
    walk: () => walk,
    last: () => last,
    reconcileSweeps,
  };
}

const PAGE = 100;

/** GitHub with `count` open pull requests: GraphQL failing, REST listing a hundred a page. */
function githubWith(count: number) {
  let pulls = Array.from({ length: count }, (_, index) => openSnapshot(index + 1).pull);
  const lastPage = Math.max(1, Math.ceil(count / PAGE));
  let pagesListed = 0;
  const port = {
    walkOpenPullRequests: vi
      .fn()
      .mockRejectedValue(
        new AppError(GithubErrors.UPSTREAM_FAILED, { extensions: { upstreamStatus: 502 } }),
      ),
    walkOpenPullRequestListing: vi.fn(
      async (_credential: unknown, _name: string, fromPage: number, maxPages: number) => {
        const toPage = Math.min(lastPage, fromPage + maxPages - 1);
        pagesListed += toPage - fromPage + 1;
        return {
          pulls: pulls.slice((fromPage - 1) * PAGE, toPage * PAGE),
          nextPage: toPage < lastPage ? toPage + 1 : null,
        };
      },
    ),
  };
  /** Closes these pull requests: the REST listing no longer has them, and the rest move up. */
  const close = (numbers: Set<number>) => {
    pulls = pulls.filter((pull) => !numbers.has(pull.number));
  };
  return { port, pagesListed: () => pagesListed, close };
}

function setup(count: number, table: ReturnType<typeof storedTable>) {
  const cache = new Map<string, unknown>();
  const github = githubWith(count);
  const fillsWhole = async (_c: unknown, _r: unknown, number: number, _k: unknown, key: string) => {
    const snapshot = openSnapshot(number);
    cache.set(key, snapshot);
    return snapshot;
  };
  const fill = vi.fn(fillsWhole);
  const source = new PullRequestSourceResolver(
    github.port as unknown as GithubPullsPort,
    {} as CacheService,
    {
      readCredential: vi.fn().mockResolvedValue({ bucket: 'b', token: 't', cacheScope: 'c' }),
    } as unknown as GithubAccessResolver,
  );
  const listings = new PullRequestListingResolver(
    {
      get: async (key: string) => cache.get(key) ?? null,
      set: async (key: string, value: unknown) => void cache.set(key, value),
    } as unknown as CacheService,
    source,
    { fill } as unknown as PullRequestSnapshotResolver,
  );
  const watches = {
    readerForSystem: vi.fn().mockResolvedValue({
      userId: 'user-1',
      address: { kind: 'installation', installationId: INSTALLATION, githubRepoId: REPO },
    }),
  } as unknown as WatchedRepositoryRepositoryPort;
  const handler = new ReconcilePullRequestsCommandHandler(
    watches,
    table.port as unknown as PullRequestRepositoryPort,
    {
      repository: vi.fn().mockResolvedValue(repositoryOf()),
    } as unknown as PullRequestDirectoryPort,
    new RepositoryWalkResolver(listings),
    new PullRequestQueueMapper(new PullRequestMapper()),
  );
  const pass = async () => {
    const outcome = await handler.execute(
      new ReconcilePullRequestsCommand({ organizationId: ORG, githubRepoId: REPO }),
    );
    // A minute between passes: the snapshot cache has let go of every fill.
    cache.clear();
    vi.advanceTimersByTime(60_000);
    return outcome;
  };
  /** GitHub answers every fill again. */
  const answers = () => fill.mockImplementation(fillsWhole);
  /** A webhook's refresh of one pull request, GitHub answering it as `snapshot`. */
  const refresh = (snapshot: ReturnType<typeof openSnapshot>) =>
    new RefreshPullRequestCommandHandler(
      watches,
      table.port as unknown as PullRequestRepositoryPort,
      { pullRequest: vi.fn().mockResolvedValue(snapshot) } as unknown as PullRequestReadPort,
      new PullRequestQueueMapper(new PullRequestMapper()),
    ).execute(
      new RefreshPullRequestCommand({
        organizationId: ORG,
        githubRepoId: REPO,
        number: snapshot.pull.number,
      }),
    );
  return { pass, fill, github, answers, refresh };
}

const rateLimited = () =>
  Promise.reject(new AppError(GithubErrors.RATE_LIMITED, { extensions: { upstreamStatus: 403 } }));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-19T10:00:00Z'), toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the reconcile over passes', () => {
  it('stores twelve pull requests that each need filling in three passes of five, then calls it synced', async () => {
    const table = storedTable();
    const { pass, fill, github } = setup(12, table);

    expect(await pass()).toBe('partial');
    expect(table.rows.size).toBe(5);
    expect(await pass()).toBe('partial');
    expect(table.rows.size).toBe(10);
    expect(table.syncedAt()).toBeNull();
    expect(await pass()).toBe('whole');

    expect([...table.rows.keys()].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 12 }, (_, index) => index + 1),
    );
    expect(table.syncedAt()).toBeInstanceOf(Date);
    expect(table.walk()).toEqual(IDLE_WALK);
    // Each pull request filled once, and its one page listed once.
    expect(fill).toHaveBeenCalledTimes(12);
    expect(github.pagesListed()).toBe(1);
  });

  it('lists each page of a long REST walk about once, filling the rest from what it listed', async () => {
    const table = storedTable();
    const { pass, fill, github } = setup(2_500, table);

    let outcome = await pass();
    for (let passes = 1; outcome === 'partial' && passes < 1_000; passes += 1) {
      outcome = await pass();
    }

    expect(outcome).toBe('whole');
    expect(table.rows.size).toBe(2_500);
    expect(fill).toHaveBeenCalledTimes(2_500);
    // Twenty-five pages, and the one page each resumed stretch reads again.
    // Listing the stretch again to reach its unfilled ones cost ten a pass.
    expect(github.pagesListed()).toBeLessThanOrEqual(2_500 / PAGE + 2);
    // GraphQL failed once, at the start; the REST cursor carried the rest.
    expect(github.port.walkOpenPullRequests).toHaveBeenCalledTimes(1);
  });

  it('ends a REST walk that resumed from a page without sweeping, so an open one its offsets skipped keeps its row', async () => {
    // A page is an offset: 150 closed between two stretches moved the rest up
    // past the one page a resumed stretch reads again, so 1,001 to 1,050 were
    // never listed, and the sweep deleted the stored row of one still open.
    const table = storedTable();
    table.rows.set(1010, storedPull(1010, { syncedAt: new Date('2026-12-01T00:00:00Z') }));
    const { pass, github } = setup(1_200, table);
    const listing = github.port.walkOpenPullRequestListing.getMockImplementation();
    github.port.walkOpenPullRequestListing.mockImplementation(async (c, n, fromPage, maxPages) => {
      if (fromPage > 1) github.close(new Set(Array.from({ length: 150 }, (_, i) => i + 1)));
      return listing?.(c, n, fromPage, maxPages) ?? { pulls: [], nextPage: null };
    });

    let outcome = await pass();
    for (let passes = 1; outcome === 'partial' && passes < 1_000; passes += 1) {
      outcome = await pass();
    }

    expect(outcome).toBe('whole');
    expect(table.rows.has(1010)).toBe(true);
    expect(table.reconcileSweeps()).toEqual([]);
    expect(table.syncedAt()).toBeInstanceOf(Date);
    expect(table.walk()).toEqual(IDLE_WALK);
  });

  it('reads every pull request again on a walk that starts past the fresh window, though GitHub moved none of their versions', async () => {
    const table = storedTable();
    const { pass, fill } = setup(3, table);

    expect(await pass()).toBe('whole');
    expect(fill).toHaveBeenCalledTimes(3);

    // Checks finished and mergeability changed meanwhile, which leaves `updated_at` as it was.
    vi.advanceTimersByTime(READ_FRESH_MS);
    expect(await pass()).toBe('whole');
    expect(fill).toHaveBeenCalledTimes(6);
  });

  it('reads nothing again on a walk that starts within the fresh window, unless its version moved', async () => {
    // Reading every one again each walk, every five minutes or so, spent the
    // installation's shared bucket on the REST fallback.
    const table = storedTable();
    const { pass, fill } = setup(3, table);

    expect(await pass()).toBe('whole');
    vi.advanceTimersByTime(READ_FRESH_MS - 3 * 60_000);
    expect(await pass()).toBe('whole');
    expect(fill).toHaveBeenCalledTimes(3);

    // A version GitHub moved is read again at once.
    const row = table.rows.get(2);
    if (row) table.rows.set(2, { ...row, githubUpdatedAt: new Date('2026-12-19T08:00:00Z') });
    expect(await pass()).toBe('whole');
    expect(fill).toHaveBeenCalledTimes(4);
    expect(fill.mock.calls[3][2]).toBe(2);
  });

  it('removes a stored pull request no pass listed once the walk ends, and keeps the listed ones', async () => {
    const table = storedTable();
    table.rows.set(99, storedPull(99, { syncedAt: new Date('2026-12-01T00:00:00Z') }));
    const { pass } = setup(6, table);

    expect(await pass()).toBe('partial');
    // Cut short: nothing removed yet.
    expect(table.rows.has(99)).toBe(true);
    expect(await pass()).toBe('whole');

    expect([...table.rows.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  /*
   * A fill GitHub refused for its rate limit used to drop the pull request
   * from the walk: the walk then ended whole, called the repository freshly
   * synced, and the pull request never appeared.
   */
  describe("when GitHub's rate limit refuses the fills", () => {
    it('keeps the ones refused while listing to read, and waits the limit out without calling it synced', async () => {
      const table = storedTable();
      const { pass, fill, answers } = setup(3, table);
      fill.mockImplementation(rateLimited);

      expect(await pass()).toBe('rate_limited');

      expect(table.walk()).toMatchObject({
        cursor: 'listed',
        pending: [1, 2, 3].map((number) => ({ number })),
      });
      expect(table.syncedAt()).toBeNull();
      expect(table.last()?.refusal).toBe('rate_limited');
      expect(table.last()?.dueAt.getTime()).toBe(Date.now() - 60_000 + 15 * 60_000);

      answers();
      expect(await pass()).toBe('whole');
      expect(table.rows.size).toBe(3);
    });

    it('keeps the pending ones it refused, and what the pass before read', async () => {
      const table = storedTable();
      const { pass, fill, answers } = setup(8, table);
      expect(await pass()).toBe('partial');
      fill.mockImplementation(rateLimited);

      expect(await pass()).toBe('rate_limited');

      expect(table.walk().pending.map((pull) => pull.number)).toEqual([6, 7, 8]);
      expect(table.rows.size).toBe(5);
      expect(table.syncedAt()).toBeNull();
      expect(table.last()?.dueAt.getTime()).toBe(Date.now() - 60_000 + 15 * 60_000);

      answers();
      expect(await pass()).toBe('whole');
      expect(table.rows.size).toBe(8);
    });
  });

  /*
   * A pull request whose read failed three times used to leave the walk with
   * nothing stored: the walk ended whole, swept, recorded the repository read,
   * and the queue showed no warning while GitHub listed one never read.
   */
  describe("when a pull request's read keeps failing", () => {
    const failsFor = (failing: number) => async (_c: unknown, _r: unknown, number: number) =>
      number === failing ? Promise.reject(new Error('socket hang up')) : openSnapshot(number);

    it('tries it three times, then ends the walk not read whole, sweeping nothing and keeping its stored row', async () => {
      const table = storedTable();
      table.rows.set(1, storedPull(1, { syncedAt: new Date('2026-12-01T00:00:00Z') }));
      table.rows.set(99, storedPull(99, { syncedAt: new Date('2026-12-01T00:00:00Z') }));
      const { pass, fill } = setup(2, table);
      fill.mockImplementation(failsFor(1));

      expect(await pass()).toBe('partial');
      expect(table.walk().pending).toEqual([
        { number: 1, updatedAt: '2026-12-19T09:00:00Z', failures: 1 },
      ]);
      expect(await pass()).toBe('partial');
      expect(await pass()).toBe('incomplete');

      expect(fill.mock.calls.filter((call) => call[2] === 1)).toHaveLength(3);
      expect(table.reconcileSweeps()).toEqual([]);
      expect([...table.rows.keys()].sort((a, b) => a - b)).toEqual([1, 2, 99]);
      expect(table.syncedAt()).toBeNull();
      expect(table.last()?.refusal).toBeNull();
      // The next walk reads it first; the queue says it was not read until then.
      expect(table.walk()).toEqual({
        cursor: null,
        startedAt: null,
        pending: [{ number: 1, updatedAt: '2026-12-19T09:00:00Z', unread: true }],
      });
    });

    it('reads it first on the next walk, and ends that walk whole once GitHub answers', async () => {
      const table = storedTable();
      const { pass, fill, answers } = setup(2, table);
      fill.mockImplementation(failsFor(1));
      for (let passes = 0; passes < 3; passes += 1) await pass();
      expect(table.rows.has(1)).toBe(false);

      answers();
      const calls = fill.mock.calls.length;
      expect(await pass()).toBe('partial');
      expect(fill.mock.calls[calls]?.[2]).toBe(1);
      expect(table.rows.has(1)).toBe(true);
      expect(await pass()).toBe('whole');

      expect(table.syncedAt()).toBeInstanceOf(Date);
      expect(table.walk()).toEqual(IDLE_WALK);
    });

    it('gives it up again after one more try on the next walk, still not read whole', async () => {
      const table = storedTable();
      const { pass, fill } = setup(2, table);
      fill.mockImplementation(failsFor(1));
      for (let passes = 0; passes < 3; passes += 1) await pass();

      const calls = fill.mock.calls.filter((call) => call[2] === 1).length;
      let outcome = await pass();
      for (let passes = 1; outcome === 'partial' && passes < 10; passes += 1)
        outcome = await pass();

      expect(outcome).toBe('incomplete');
      expect(fill.mock.calls.filter((call) => call[2] === 1).length - calls).toBe(3);
      expect(table.syncedAt()).toBeNull();
      expect(table.walk().pending).toEqual([
        { number: 1, updatedAt: '2026-12-19T09:00:00Z', unread: true },
      ]);
    });
  });

  /*
   * A pull request GitHub answered but whose parts it refused came back as a
   * snapshot, not a refusal: the walk went on a minute later, could end whole,
   * and the part-read row then passed for fresh.
   */
  describe('when GitHub answers a pull request but refuses one of its parts', () => {
    it('keeps one whose checks hit the rate limit to read, stores nothing of it, and waits', async () => {
      const table = storedTable();
      const { pass, fill, answers } = setup(2, table);
      fill.mockImplementation(async (_c, _r, number) =>
        number === 2
          ? { ...openSnapshot(number), checks: { value: null, refusal: 'rate_limited' as const } }
          : openSnapshot(number),
      );

      expect(await pass()).toBe('rate_limited');

      expect(table.walk().pending).toEqual([{ number: 2, updatedAt: '2026-12-19T09:00:00Z' }]);
      expect([...table.rows.keys()]).toEqual([1]);
      expect(table.syncedAt()).toBeNull();
      expect(table.last()?.dueAt.getTime()).toBe(Date.now() - 60_000 + 15 * 60_000);

      answers();
      expect(await pass()).toBe('whole');
      expect(table.rows.get(2)?.checks).toBe('passing');
    });

    it('tries one whose files keep failing three times, then stores it as far as it was read', async () => {
      const table = storedTable();
      const { pass, fill } = setup(1, table);
      fill.mockImplementation(async (_c, _r, number) => ({
        ...openSnapshot(number),
        files: { value: null, refusal: 'failed' as const },
      }));

      expect(await pass()).toBe('partial');
      expect(table.rows.size).toBe(0);
      expect(await pass()).toBe('partial');
      expect(await pass()).toBe('whole');

      expect(fill).toHaveBeenCalledTimes(3);
      expect(table.rows.get(1)?.gaps).toContainEqual({ what: 'files', refusal: 'failed' });

      // Stored part-read, it is not fresh: the next walk tries it again, within the window.
      vi.advanceTimersByTime(4 * 60_000);
      await pass();
      expect(fill).toHaveBeenCalledTimes(4);
    });

    it("reads again on the next walk one a webhook's refresh stored part-read, though it is within the fresh window", async () => {
      // The refresh stamped the part-read row as read, so the walks skipped it
      // for up to twenty minutes after GitHub answered again.
      const table = storedTable();
      const { pass, fill, refresh } = setup(2, table);
      expect(await pass()).toBe('whole');

      await refresh({
        ...openSnapshot(2),
        checks: { value: null, refusal: 'rate_limited' as const },
      });
      expect(table.rows.get(2)?.gaps).toEqual([{ what: 'checks', refusal: 'rate_limited' }]);

      vi.advanceTimersByTime(4 * 60_000);
      expect(await pass()).toBe('whole');
      expect(fill.mock.calls.slice(2).map((call) => call[2])).toEqual([2]);
      expect(table.rows.get(2)?.gaps).toEqual([]);
      expect(table.rows.get(2)?.checks).toBe('passing');
    });

    it('keeps skipping within the fresh window one whose part GitHub refused for good', async () => {
      // No access to checks is an answer: reading it again each walk would spend the bucket for the same one.
      const table = storedTable();
      const { pass, fill, refresh } = setup(1, table);
      expect(await pass()).toBe('whole');
      await refresh({ ...openSnapshot(1), checks: { value: null, refusal: 'forbidden' as const } });

      vi.advanceTimersByTime(4 * 60_000);
      expect(await pass()).toBe('whole');
      expect(fill).toHaveBeenCalledTimes(1);
    });
  });
});
