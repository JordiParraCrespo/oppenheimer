import type { CacheService } from '@oppenheimer/backend-cache';
import { describe, expect, it, vi } from 'vitest';
import type { PullRequestDirectoryPort } from '../../../../github/application/pull-request-directory.port';
import { PullRequestListingResolver } from '../../../../github/application/pull-request-listing.resolver';
import type { PullRequestSnapshotResolver } from '../../../../github/application/pull-request-snapshot.resolver';
import type {
  OpenPullRequestsStretch,
  PullRequestSourceResolver,
} from '../../../../github/application/pull-request-source.resolver';
import {
  INSTALLATION,
  ORG,
  openSnapshot,
  REPO,
  repositoryOf,
  storedPull,
} from '../../../__tests__/stored-pull-request.spec-support';
import type {
  PullRequestRepositoryPort,
  StoredPullRequest,
} from '../../../database/pull-request.repository.port';
import type { WatchedRepositoryRepositoryPort } from '../../../database/watched-repository.repository.port';
import type { RepositoryWalk } from '../../../domain/pull-request-sync.policy';
import { PullRequestMapper } from '../../../pull-request.mapper';
import { PullRequestQueueMapper } from '../../../pull-request-queue.mapper';
import { ReconcilePullRequestsCommand } from '../reconcile-pull-requests.command';
import { ReconcilePullRequestsCommandHandler } from '../reconcile-pull-requests.command-handler';

/**
 * Passes of the reconcile over a repository whose pull requests GitHub's one
 * read cannot answer whole, through the real listing and its fill budget of
 * five. Progress was counted against the snapshot cache, which keeps a filled
 * pull request half a minute: by the next pass the five filled were gone from
 * it and were filled again, so the sixth was never stored and the repository
 * synced for ever. Progress is counted against the stored rows now.
 */

/** A repository's walk and rows as the table keeps them, for one workspace. */
function storedTable() {
  const rows = new Map<number, StoredPullRequest>();
  let walk: RepositoryWalk = { cursor: null, startedAt: null };
  let syncedAt: Date | null = null;
  const port = {
    walkForSystem: vi.fn(async () => walk),
    storedVersionsForSystem: vi.fn(
      async () => new Map([...rows].map(([number, row]) => [number, row.githubUpdatedAt])),
    ),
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
    recordSync: vi.fn(async (input: { syncedAt?: Date; walk: RepositoryWalk }) => {
      walk = input.walk;
      if (input.syncedAt) syncedAt = input.syncedAt;
    }),
  };
  return { port, rows, syncedAt: () => syncedAt };
}

function setup(numbers: number[], table: ReturnType<typeof storedTable>) {
  const cache = new Map<string, unknown>();
  const source = {
    walkOpen: vi.fn(
      async (): Promise<OpenPullRequestsStretch> => ({
        ok: true,
        credential: { bucket: 'b', token: 't', cacheScope: 'c' } as never,
        // Every one past its page in the one read: each is filled the long way.
        whole: [],
        unfilled: numbers.map((number) => openSnapshot(number).pull),
        known: new Map(),
        next: null,
      }),
    ),
  };
  const fill = vi.fn(async (_c: unknown, _r: unknown, number: number, _k: unknown, key: string) => {
    const snapshot = openSnapshot(number);
    cache.set(key, snapshot);
    return snapshot;
  });
  const listings = new PullRequestListingResolver(
    {
      get: async (key: string) => cache.get(key) ?? null,
      set: async (key: string, value: unknown) => void cache.set(key, value),
    } as unknown as CacheService,
    source as unknown as PullRequestSourceResolver,
    { fill } as unknown as PullRequestSnapshotResolver,
  );
  const handler = new ReconcilePullRequestsCommandHandler(
    {
      readerForSystem: vi.fn().mockResolvedValue({
        userId: 'user-1',
        address: { kind: 'installation', installationId: INSTALLATION, githubRepoId: REPO },
      }),
    } as unknown as WatchedRepositoryRepositoryPort,
    table.port as unknown as PullRequestRepositoryPort,
    {
      repository: vi.fn().mockResolvedValue(repositoryOf()),
    } as unknown as PullRequestDirectoryPort,
    listings,
    new PullRequestQueueMapper(new PullRequestMapper()),
  );
  const pass = async () => {
    const outcome = await handler.execute(
      new ReconcilePullRequestsCommand({ organizationId: ORG, githubRepoId: REPO }),
    );
    // Half a minute between passes: the snapshot cache has let go of every fill.
    cache.clear();
    return outcome;
  };
  return { pass, fill };
}

describe('the reconcile over passes', () => {
  it('stores twelve pull requests that each need filling in three passes of five, then calls it synced', async () => {
    const table = storedTable();
    const { pass, fill } = setup(
      Array.from({ length: 12 }, (_, index) => index + 1),
      table,
    );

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
    // Each pull request filled once: no pass spent GitHub's budget on one already stored.
    expect(fill).toHaveBeenCalledTimes(12);
  });

  it('removes a stored pull request no pass listed once the walk ends, and keeps the listed ones', async () => {
    const table = storedTable();
    table.rows.set(99, storedPull(99, { syncedAt: new Date('2026-12-01T00:00:00Z') }));
    const { pass } = setup([1, 2, 3, 4, 5, 6], table);

    expect(await pass()).toBe('partial');
    // Cut short: nothing removed yet.
    expect(table.rows.has(99)).toBe(true);
    expect(await pass()).toBe('whole');

    expect([...table.rows.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
