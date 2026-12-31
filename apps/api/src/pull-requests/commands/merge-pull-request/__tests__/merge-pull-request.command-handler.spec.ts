import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError, systemClock } from '@oppenheimer/backend-core';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { pullRequestWriteFake } from '../../../../github/__tests__/github-ports.spec-support';
import { GithubErrors } from '../../../../github/domain/github.errors';
import { pullRequestRepositoryFake } from '../../../__tests__/pull-requests-ports.spec-support';
import { MergePullRequestCommand } from '../merge-pull-request.command';
import { MergePullRequestCommandHandler } from '../merge-pull-request.command-handler';

/**
 * A merge from the console left the stored row open: the Inbox listed the pull
 * request as open and mergeable until a webhook or the next reconcile caught
 * up. Once GitHub has merged it the row is closed, and only then.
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

function merge(result: () => Promise<void>) {
  const writes = { merge: vi.fn(result) };
  const pulls = { close: vi.fn().mockResolvedValue(undefined) };
  const handler = new MergePullRequestCommandHandler(
    pullRequestWriteFake(writes),
    pullRequestRepositoryFake(pulls),
    systemClock,
  );
  const run = () =>
    handler.execute(
      new MergePullRequestCommand({ scope: SCOPE, address: ADDRESS, method: 'squash' }),
    );
  return { run, pulls };
}

describe('merging from the console', () => {
  it('closes the stored row once GitHub merged it', async () => {
    const subject = merge(() => Promise.resolve());

    await subject.run();

    expect(subject.pulls.close).toHaveBeenCalledWith('org-acme', 1, 7, expect.any(Date));
  });

  it('leaves the row open when GitHub refused the merge', async () => {
    const subject = merge(() => Promise.reject(new AppError(GithubErrors.MERGE_REFUSED)));

    await expect(subject.run()).rejects.toMatchObject({ code: 'GITHUB_014' });

    expect(subject.pulls.close).not.toHaveBeenCalled();
  });

  // A table that failed after GitHub merged answered 500 for a merge that happened.
  it('answers the merge GitHub made though the row failed to close', async () => {
    const subject = merge(() => Promise.resolve());
    subject.pulls.close.mockRejectedValue(new Error('connection terminated'));

    await expect(subject.run()).resolves.toBeUndefined();
  });
});
