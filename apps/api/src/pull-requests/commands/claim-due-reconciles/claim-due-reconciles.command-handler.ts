import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Duration, Time } from '@oppenheimer/backend-core';
import type { PullRequestSyncJobsPort } from '../../application/pull-request-sync-jobs.port';
import type { PullRequestRepositoryPort } from '../../database/pull-request.repository.port';
import { RECONCILE_BATCH, RECONCILE_LEASE_MS } from '../../domain/pull-request-sync.policy';
import { PULL_REQUEST_REPOSITORY, PULL_REQUEST_SYNC_JOBS } from '../../pull-requests.di-tokens';
import { ClaimDueReconcilesCommand } from './claim-due-reconciles.command';

/**
 * Claims the repositories due a reconcile, oldest due first, and queues each.
 * The claim moves `dueAt` past a lease, so a second tick or replica does not
 * queue one twice; the reconcile sets the real next time when it ends, and a
 * reconcile that never ran is due again once the lease is over. One that could
 * not be queued does not leave the rest waiting out their leases: its failure is
 * thrown after them.
 */
@CommandHandler(ClaimDueReconcilesCommand)
export class ClaimDueReconcilesCommandHandler
  implements ICommandHandler<ClaimDueReconcilesCommand, number>
{
  constructor(
    @Inject(PULL_REQUEST_REPOSITORY)
    private readonly pulls: PullRequestRepositoryPort,
    @Inject(PULL_REQUEST_SYNC_JOBS)
    private readonly jobs: PullRequestSyncJobsPort,
  ) {}

  async execute({ now }: ClaimDueReconcilesCommand): Promise<number> {
    const due = await this.pulls.claimDue(
      now,
      Time.fromDate(now).add(Duration.milliseconds(RECONCILE_LEASE_MS)).toDate(),
      RECONCILE_BATCH,
    );
    const failures: unknown[] = [];
    for (const repository of due) {
      try {
        await this.jobs.reconcile(repository.organizationId, repository.githubRepoId);
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) throw failures[0];
    return due.length;
  }
}
