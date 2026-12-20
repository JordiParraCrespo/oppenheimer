import { AppError } from '@oppenheimer/backend-core';
import { describe, expect, it, vi } from 'vitest';
import type { PullRequestReadPort } from '../../../../github/application/pull-request-read.port';
import { GithubErrors } from '../../../../github/domain/github.errors';
import {
  INSTALLATION,
  ORG,
  openSnapshot,
  REPO,
} from '../../../__tests__/stored-pull-request.spec-support';
import type { PullRequestRepositoryPort } from '../../../database/pull-request.repository.port';
import type { WatchedRepositoryRepositoryPort } from '../../../database/watched-repository.repository.port';
import { PullRequestMapper } from '../../../pull-request.mapper';
import { PullRequestQueueMapper } from '../../../pull-request-queue.mapper';
import { RefreshPullRequestCommand } from '../refresh-pull-request.command';
import { RefreshPullRequestCommandHandler } from '../refresh-pull-request.command-handler';

/**
 * The read a webhook asks for stores the pull request as GitHub now has it:
 * its new head, title, reviewers and checks, or closed. GitHub refusing the
 * read leaves the stored row for the reconcile.
 */

const address = { kind: 'installation' as const, installationId: INSTALLATION, githubRepoId: REPO };

function setup(read: ReturnType<typeof openSnapshot> | Error, watched = true) {
  const watches = {
    readerForSystem: vi.fn().mockResolvedValue(watched ? { userId: 'user-1', address } : null),
  };
  const pulls = { upsert: vi.fn().mockResolvedValue(undefined) };
  const reads = {
    pullRequest:
      read instanceof Error ? vi.fn().mockRejectedValue(read) : vi.fn().mockResolvedValue(read),
  };
  const handler = new RefreshPullRequestCommandHandler(
    watches as unknown as WatchedRepositoryRepositoryPort,
    pulls as unknown as PullRequestRepositoryPort,
    reads as unknown as PullRequestReadPort,
    new PullRequestQueueMapper(new PullRequestMapper()),
  );
  const run = () =>
    handler.execute(
      new RefreshPullRequestCommand({ organizationId: ORG, githubRepoId: REPO, number: 7 }),
    );
  return { run, pulls, reads };
}

describe('refreshing a pull request a webhook named', () => {
  it('stores what GitHub now says, read through the watch’s own address', async () => {
    const subject = setup(
      openSnapshot(7, {
        title: 'Renamed',
        headSha: 'new',
        requestedReviewers: ['ana'],
        updatedAt: '2026-12-19T11:00:00Z',
      }),
    );

    expect(await subject.run()).toBe(true);

    expect(subject.reads.pullRequest).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', organizationId: ORG }),
      { ...address, number: 7 },
    );
    const [[row]] = subject.pulls.upsert.mock.calls[0];
    expect(row).toMatchObject({
      number: 7,
      title: 'Renamed',
      headSha: 'new',
      requestedReviewers: ['ana'],
      closedAt: null,
      githubUpdatedAt: new Date('2026-12-19T11:00:00Z'),
    });
  });

  it('stores a merged one as closed, so the queue drops it at once', async () => {
    const subject = setup(openSnapshot(7, { state: 'closed', merged: true }));

    await subject.run();

    const [[row]] = subject.pulls.upsert.mock.calls[0];
    expect(row.closedAt).toBeInstanceOf(Date);
  });

  it('leaves the row as it was when GitHub refuses the read', async () => {
    const subject = setup(new AppError(GithubErrors.RATE_LIMITED));

    expect(await subject.run()).toBe(false);

    expect(subject.pulls.upsert).not.toHaveBeenCalled();
  });

  it('reads nothing for a workspace that no longer watches the repository', async () => {
    const subject = setup(openSnapshot(7), false);

    expect(await subject.run()).toBe(false);

    expect(subject.reads.pullRequest).not.toHaveBeenCalled();
  });
});
