import { describe, expect, it, vi } from 'vitest';
import type { OpenPullRequestStretch } from '../../../../github/application/pull-request-access.port';
import type { PullRequestDirectoryPort } from '../../../../github/application/pull-request-directory.port';
import type { PullRequestListingPort } from '../../../../github/application/pull-request-listing.port';
import {
  INSTALLATION,
  ORG,
  openSnapshot,
  REPO,
  repositoryOf,
} from '../../../__tests__/stored-pull-request.spec-support';
import { RepositoryWalkResolver } from '../../../application/repository-walk.resolver';
import type { PullRequestRepositoryPort } from '../../../database/pull-request.repository.port';
import type { WatchedRepositoryRepositoryPort } from '../../../database/watched-repository.repository.port';
import { IDLE_WALK, type RepositoryWalk } from '../../../domain/pull-request-sync.policy';
import { PullRequestMapper } from '../../../pull-request.mapper';
import { PullRequestQueueMapper } from '../../../pull-request-queue.mapper';
import { ReconcilePullRequestsCommand } from '../reconcile-pull-requests.command';
import { ReconcilePullRequestsCommandHandler } from '../reconcile-pull-requests.command-handler';

/**
 * A watched repository's reconcile: what GitHub lists is stored, what it no
 * longer lists goes once a walk has listed them all, and a read cut short or
 * refused never passes for a repository with no pull requests. A listing cut
 * at its first hundred once removed the longest-waiting pull requests.
 */

const reader = {
  userId: 'user-1',
  address: { kind: 'installation' as const, installationId: INSTALLATION, githubRepoId: REPO },
};

function setup(
  read: Partial<OpenPullRequestStretch> | Error,
  options: { watched?: boolean; walk?: RepositoryWalk } = {},
) {
  const watches = {
    readerForSystem: vi.fn().mockResolvedValue(options.watched === false ? null : reader),
  };
  const pulls = {
    walkForSystem: vi.fn().mockResolvedValue(options.walk ?? IDLE_WALK),
    storedVersionsForSystem: vi.fn().mockResolvedValue(new Map()),
    reconcile: vi.fn().mockResolvedValue(undefined),
    recordSync: vi.fn().mockResolvedValue(undefined),
    clearRepository: vi.fn().mockResolvedValue(undefined),
    dropRepository: vi.fn().mockResolvedValue(undefined),
  };
  const directory = { repository: vi.fn().mockResolvedValue(repositoryOf()) };
  const listings = {
    readBudget: vi.fn().mockReturnValue({ reserve: () => 0 }),
    walkOpenPullRequests:
      read instanceof Error
        ? vi.fn().mockRejectedValue(read)
        : vi.fn().mockResolvedValue({
            repository: repositoryOf(),
            snapshots: [],
            deferred: 0,
            unfilled: [],
            refused: [],
            gaps: [],
            listed: [],
            next: null,
            ...read,
          }),
    fillListed: vi.fn(
      async (_scope: unknown, repository: unknown, pulls: { number: number }[]) => ({
        repository,
        snapshots: pulls.map((pull) => openSnapshot(pull.number)),
        deferred: 0,
        unfilled: [],
        refused: [],
        gaps: [],
      }),
    ),
  };
  const handler = new ReconcilePullRequestsCommandHandler(
    watches as unknown as WatchedRepositoryRepositoryPort,
    pulls as unknown as PullRequestRepositoryPort,
    directory as unknown as PullRequestDirectoryPort,
    new RepositoryWalkResolver(listings as unknown as PullRequestListingPort),
    new PullRequestQueueMapper(new PullRequestMapper()),
  );
  const run = () =>
    handler.execute(new ReconcilePullRequestsCommand({ organizationId: ORG, githubRepoId: REPO }));
  return { run, pulls, listings, directory };
}

describe('reconciling a watched repository', () => {
  it('stores what GitHub lists, as the person watching reads it, and keeps only the listed numbers', async () => {
    const before = Date.now();
    const subject = setup({
      snapshots: [openSnapshot(3), openSnapshot(5, { draft: true })],
      listed: [3, 5],
    });

    expect(await subject.run()).toBe('whole');

    const [scope, repository] = subject.listings.walkOpenPullRequests.mock.calls[0];
    expect(scope).toMatchObject({ userId: 'user-1', organizationId: ORG });
    expect(repository.githubRepoId).toBe(REPO);
    const [input] = subject.pulls.reconcile.mock.calls[0];
    expect(input.listed).toEqual([3, 5]);
    expect(input.rows.map((row: { number: number }) => row.number)).toEqual([3, 5]);
    expect(input.rows[1]).toMatchObject({ draft: true, blocker: 'draft', organizationId: ORG });
    // The walk ended in this pass: it sweeps what it did not list since it began,
    // which the rows it wrote are newer than.
    expect(input.sweepBefore.getTime()).toBeGreaterThanOrEqual(before);
    expect(input.rows[0].syncedAt.getTime()).toBeGreaterThanOrEqual(input.sweepBefore.getTime());
    const [sync] = subject.pulls.recordSync.mock.calls[0];
    expect(sync).toMatchObject({ organizationId: ORG, githubRepoId: REPO, refusal: null });
    expect(sync.syncedAt).toBeInstanceOf(Date);
    expect(sync.dueAt.getTime() - sync.syncedAt.getTime()).toBe(5 * 60_000);
  });

  it('keeps a pull request the budget deferred, and comes back without calling it synced', async () => {
    // What breaks this: a deferred pull request taken for closed, or the queue
    // saying "updated just now" over a repository read in part.
    const left = { number: 4, updatedAt: '2026-12-19T09:00:00Z' };
    const subject = setup({
      snapshots: [openSnapshot(3)],
      listed: [3, 4],
      deferred: 1,
      unfilled: [left],
    });

    expect(await subject.run()).toBe('partial');

    const [input] = subject.pulls.reconcile.mock.calls[0];
    expect(input.listed).toEqual([3, 4]);
    expect(input.sweepBefore).toBeNull();
    const [sync] = subject.pulls.recordSync.mock.calls[0];
    expect(sync.syncedAt).toBeUndefined();
    expect(sync.dueAt.getTime() - Date.now()).toBeLessThanOrEqual(60_000);
    // The listing ended; the one left is kept to fill, not listed again.
    expect(sync.walk).toEqual({ cursor: 'listed', startedAt: expect.any(Date), pending: [left] });
  });

  it('fills what the walk left before listing anything more, then ends the walk', async () => {
    // Listing the stretch again on every pass to reach these is what spent an
    // installation's GitHub budget on a long REST walk.
    const began = new Date('2026-12-19T09:00:00Z');
    const left = { number: 4, updatedAt: '2026-12-19T09:00:00Z' };
    const subject = setup({}, { walk: { cursor: 'listed', startedAt: began, pending: [left] } });

    expect(await subject.run()).toBe('whole');

    expect(subject.listings.walkOpenPullRequests).not.toHaveBeenCalled();
    expect(subject.listings.fillListed.mock.calls[0][2]).toEqual([left]);
    const [input] = subject.pulls.reconcile.mock.calls[0];
    expect(input.rows.map((row: { number: number }) => row.number)).toEqual([4]);
    expect(input.sweepBefore).toEqual(began);
    expect(subject.pulls.recordSync.mock.calls[0][0].walk).toEqual(IDLE_WALK);
  });

  it('removes nothing while the listing is cut short, and resumes where it stopped', async () => {
    const subject = setup({ snapshots: [openSnapshot(3)], listed: [3], next: 'g:after-3' });

    expect(await subject.run()).toBe('partial');

    expect(subject.pulls.reconcile.mock.calls[0][0].sweepBefore).toBeNull();
    const [sync] = subject.pulls.recordSync.mock.calls[0];
    expect(sync.syncedAt).toBeUndefined();
    expect(sync.walk).toEqual({ cursor: 'g:after-3', startedAt: expect.any(Date), pending: [] });
  });

  it('sweeps from when the walk began once its last stretch is read, and ends the walk', async () => {
    const began = new Date('2026-12-19T09:00:00Z');
    const subject = setup(
      { snapshots: [openSnapshot(9)], listed: [9] },
      { walk: { cursor: 'g:after-3', startedAt: began, pending: [] } },
    );

    expect(await subject.run()).toBe('whole');

    expect(subject.listings.walkOpenPullRequests.mock.calls[0][2]).toMatchObject({
      cursor: 'g:after-3',
    });
    expect(subject.pulls.reconcile.mock.calls[0][0].sweepBefore).toEqual(began);
    const [sync] = subject.pulls.recordSync.mock.calls[0];
    expect(sync.syncedAt).toBeInstanceOf(Date);
    expect(sync.walk).toEqual(IDLE_WALK);
  });

  it('keeps what was stored when GitHub says "not now", and waits out a rate limit', async () => {
    const subject = setup({ gaps: [{ what: 'repository', refusal: 'rate_limited' }] });

    expect(await subject.run()).toBe('rate_limited');

    expect(subject.pulls.reconcile).not.toHaveBeenCalled();
    expect(subject.pulls.clearRepository).not.toHaveBeenCalled();
    const [sync] = subject.pulls.recordSync.mock.calls[0];
    expect(sync).toMatchObject({ refusal: 'rate_limited' });
    expect(sync.syncedAt).toBeUndefined();
    expect(sync.dueAt.getTime() - Date.now()).toBeGreaterThan(10 * 60_000);
  });

  it('clears the rows of a repository the reader can no longer reach, and says why instead of syncing', async () => {
    const subject = setup({});
    subject.directory.repository.mockResolvedValue('not_found');

    expect(await subject.run()).toBe('not_found');

    expect(subject.listings.walkOpenPullRequests).not.toHaveBeenCalled();
    expect(subject.pulls.clearRepository).toHaveBeenCalledWith(ORG, REPO);
    const [sync] = subject.pulls.recordSync.mock.calls[0];
    expect(sync).toMatchObject({ refusal: 'not_found', walk: IDLE_WALK });
    expect(sync.syncedAt).toBeInstanceOf(Date);
  });

  it('drops the repository once nobody in the workspace watches it', async () => {
    const subject = setup({}, { watched: false });

    expect(await subject.run()).toBe('unwatched');

    expect(subject.pulls.dropRepository).toHaveBeenCalledWith(ORG, REPO);
    expect(subject.listings.walkOpenPullRequests).not.toHaveBeenCalled();
  });
});
