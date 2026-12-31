import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError, systemClock } from '@oppenheimer/backend-core';
import type { SubmitPullRequestReviewDto } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { pullRequestWriteFake } from '../../../../github/__tests__/github-ports.spec-support';
import type { PullRequestAddress } from '../../../../github/application/pull-requests/pull-request-access.port';
import type { PullRequestWritePort } from '../../../../github/application/pull-requests/pull-request-write.port';
import { GithubErrors } from '../../../../github/domain/github.errors';
import {
  pullRequestRepositoryFake,
  pullRequestSyncJobsFake,
} from '../../../__tests__/pull-requests-ports.spec-support';
import { SubmitPullRequestReviewCommand } from '../submit-pull-request-review.command';
import { SubmitPullRequestReviewCommandHandler } from '../submit-pull-request-review.command-handler';

/**
 * The two approvals: Approve only approves and leaves the merge to the
 * reviewer; Approve and merge merges now when GitHub lets it, and otherwise
 * hands the merge to GitHub's auto-merge. GitHub's own refusals are the
 * adapter's, covered by the GitHub module.
 */
const SCOPE: AccessScope = {
  userId: testId('user-1'),
  organizationId: testId('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};
const ADDRESS = {
  kind: 'installation' as const,
  installationId: 'inst',
  githubRepoId: 1,
  number: 7,
};

function access(merge: () => Promise<void>, autoMerge = true) {
  return {
    submitReview: vi.fn().mockResolvedValue(undefined),
    merge: vi.fn(merge),
    enableAutoMerge: vi.fn().mockResolvedValue(autoMerge),
  } satisfies Pick<PullRequestWritePort, 'submitReview' | 'merge' | 'enableAutoMerge'>;
}

const stored = {
  pulls: { close: vi.fn().mockResolvedValue(undefined) },
  jobs: { refresh: vi.fn().mockResolvedValue(undefined) },
};

function submit(
  port: ReturnType<typeof access>,
  verdict: SubmitPullRequestReviewDto['verdict'],
  address: PullRequestAddress = ADDRESS,
) {
  stored.pulls.close.mockClear();
  stored.jobs.refresh.mockClear();
  return new SubmitPullRequestReviewCommandHandler(
    pullRequestWriteFake(port),
    pullRequestRepositoryFake(stored.pulls),
    pullRequestSyncJobsFake(stored.jobs),
    systemClock,
  ).execute(
    new SubmitPullRequestReviewCommand({
      scope: SCOPE,
      address,
      review: { verdict, comments: [] },
    }),
  );
}

const refused = () => Promise.reject(new AppError(GithubErrors.MERGE_REFUSED));

describe('submitting a review', () => {
  it('approves without merging when the verdict is Approve', async () => {
    const port = access(() => Promise.resolve());
    await expect(submit(port, 'approve')).resolves.toEqual({ merged: false, autoMerge: false });
    expect(port.submitReview).toHaveBeenCalledWith(SCOPE, 'user-1', ADDRESS, {
      event: 'APPROVE',
      body: undefined,
      comments: [],
    });
    expect(port.merge).not.toHaveBeenCalled();
    expect(port.enableAutoMerge).not.toHaveBeenCalled();
  });

  it('merges at once when GitHub allows it, and asks for no auto-merge', async () => {
    const port = access(() => Promise.resolve());
    await expect(submit(port, 'approve_and_merge')).resolves.toEqual({
      merged: true,
      autoMerge: false,
    });
    expect(port.submitReview.mock.calls[0]?.[3]).toMatchObject({ event: 'APPROVE' });
    expect(port.enableAutoMerge).not.toHaveBeenCalled();
  });

  it('turns on auto-merge when GitHub will not merge yet', async () => {
    const port = access(refused);
    await expect(submit(port, 'approve_and_merge')).resolves.toEqual({
      merged: false,
      autoMerge: true,
    });
    expect(port.enableAutoMerge).toHaveBeenCalledWith(SCOPE, 'user-1', ADDRESS, 'squash');
  });

  it('leaves the pull request waiting when the repository does not allow auto-merge', async () => {
    const port = access(refused, false);
    await expect(submit(port, 'approve_and_merge')).resolves.toEqual({
      merged: false,
      autoMerge: false,
    });
  });

  it('passes any other merge failure on and asks for no auto-merge', async () => {
    const port = access(() => Promise.reject(new AppError(GithubErrors.USER_NOT_CONNECTED)));
    await expect(submit(port, 'approve_and_merge')).rejects.toMatchObject({ code: 'GITHUB_012' });
    expect(port.enableAutoMerge).not.toHaveBeenCalled();
  });

  // Reviews are made in the person's name; a repository only their token
  // reads has nobody to make one as, so nothing reaches GitHub.
  it('reviews nothing on a repository read through a token, with GITHUB_022', async () => {
    const port = access(() => Promise.resolve());

    await expect(
      submit(port, 'approve_and_merge', { kind: 'tokens', githubRepoId: 1, number: 7 }),
    ).rejects.toMatchObject({ code: 'GITHUB_022' });
    expect(port.submitReview).not.toHaveBeenCalled();
    expect(port.merge).not.toHaveBeenCalled();
  });

  // The stored queue listed a pull request merged from the console as open,
  // and a reviewed one with its old blocker, until a webhook or the next
  // reconcile caught up.
  it('closes the stored row once it merged, and reads it again after any other review', async () => {
    await submit(
      access(() => Promise.resolve()),
      'approve_and_merge',
    );
    expect(stored.pulls.close).toHaveBeenCalledWith('org-acme', 1, 7, expect.any(Date));
    expect(stored.jobs.refresh).not.toHaveBeenCalled();

    await submit(access(refused), 'approve_and_merge');
    expect(stored.pulls.close).not.toHaveBeenCalled();
    expect(stored.jobs.refresh).toHaveBeenCalledWith('org-acme', 1, 7, expect.any(Number));
  });

  // A queue that failed after GitHub took the review answered 500, and the
  // review was posted twice when it was sent again.
  it('answers the review GitHub took though the queue failed to follow it', async () => {
    stored.jobs.refresh.mockRejectedValueOnce(new Error('redis unavailable'));
    await expect(submit(access(refused), 'approve')).resolves.toEqual({
      merged: false,
      autoMerge: false,
    });
    expect(stored.jobs.refresh).toHaveBeenCalled();
  });
});
