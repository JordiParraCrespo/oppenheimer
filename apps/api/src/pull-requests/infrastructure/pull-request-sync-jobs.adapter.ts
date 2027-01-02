import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { type OrganizationId, QUEUE_NAMES } from '@oppenheimer/shared';
import type { Queue } from 'bullmq';
import type { PullRequestSyncJobsPort } from '../application/pull-request-sync-jobs.port';

export const RECONCILE_JOB = 'reconcile';
export const REFRESH_JOB = 'refresh';
export const TICK_JOB = 'tick';

export interface ReconcileJobData {
  organizationId: OrganizationId;
  githubRepoId: number;
}

export interface RefreshJobData extends ReconcileJobData {
  number: number;
}

/**
 * The sync's jobs on BullMQ. A job is deduplicated by what it reads while it
 * waits, and one asked for while it runs is kept for after it
 * (`keepLastIfActive`), so what changed during a read is read again.
 */
@Injectable()
export class PullRequestSyncJobsAdapter implements PullRequestSyncJobsPort {
  constructor(@InjectQueue(QUEUE_NAMES.PULL_REQUEST_SYNC) private readonly queue: Queue) {}

  async reconcile(organizationId: OrganizationId, githubRepoId: number): Promise<void> {
    const data: ReconcileJobData = { organizationId, githubRepoId };
    await this.queue.add(RECONCILE_JOB, data, {
      deduplication: {
        id: `${RECONCILE_JOB}:${organizationId}:${githubRepoId}`,
        keepLastIfActive: true,
      },
    });
  }

  async refresh(
    organizationId: OrganizationId,
    githubRepoId: number,
    number: number,
    delayMs: number,
  ): Promise<void> {
    const data: RefreshJobData = { organizationId, githubRepoId, number };
    await this.queue.add(REFRESH_JOB, data, {
      delay: delayMs,
      deduplication: {
        id: `${REFRESH_JOB}:${organizationId}:${githubRepoId}:${number}`,
        keepLastIfActive: true,
      },
    });
  }
}
