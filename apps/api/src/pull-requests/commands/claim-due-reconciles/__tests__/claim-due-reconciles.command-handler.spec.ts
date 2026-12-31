import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  pullRequestRepositoryFake,
  pullRequestSyncJobsFake,
} from '../../../__tests__/pull-requests-ports.spec-support';
import { ClaimDueReconcilesCommand } from '../claim-due-reconciles.command';
import { ClaimDueReconcilesCommandHandler } from '../claim-due-reconciles.command-handler';

const NOW = new Date('2026-12-30T10:00:00Z');

function setup() {
  const pulls = pullRequestRepositoryFake({
    claimDue: async () =>
      [1, 2, 3].map((githubRepoId) => ({ organizationId: testId('org-1'), githubRepoId })),
  });
  const jobs = pullRequestSyncJobsFake({ reconcile: async () => undefined });
  const run = () =>
    new ClaimDueReconcilesCommandHandler(pulls, jobs).execute(
      new ClaimDueReconcilesCommand({ now: NOW }),
    );
  return { jobs, run };
}

describe('ClaimDueReconcilesCommandHandler', () => {
  it('queues a reconcile of each repository it claimed, and answers how many', async () => {
    const { jobs, run } = setup();
    expect(await run()).toBe(3);
    expect(jobs.reconcile.mock.calls).toEqual([
      ['org-1', 1],
      ['org-1', 2],
      ['org-1', 3],
    ]);
  });

  // Regression: the claim already moved every one of them past a lease, so the
  // repositories after the one that failed waited the lease out unread.
  it('queues the ones after one that fails, names it, then throws that failure', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { jobs, run } = setup();
    jobs.reconcile.mockRejectedValueOnce(new Error('redis went away'));

    await expect(run()).rejects.toThrow('redis went away');
    expect(jobs.reconcile).toHaveBeenCalledTimes(3);
    expect(logged.mock.calls).toEqual([
      [expect.objectContaining({ organizationId: 'org-1', githubRepoId: 1 })],
    ]);
  });
});
