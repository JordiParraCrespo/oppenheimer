import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import type { Job, Queue } from 'bullmq';
import { ClaimDueReconcilesCommand } from '../commands/claim-due-reconciles/claim-due-reconciles.command';
import { ReconcilePullRequestsCommand } from '../commands/reconcile-pull-requests/reconcile-pull-requests.command';
import { RefreshPullRequestCommand } from '../commands/refresh-pull-request/refresh-pull-request.command';
import { RECONCILE_TICK_MS } from '../domain/pull-request-sync.policy';
import {
  RECONCILE_JOB,
  REFRESH_JOB,
  type ReconcileJobData,
  type RefreshJobData,
  TICK_JOB,
} from './pull-request-sync-jobs.adapter';

const SCHEDULER_ID = 'pull-request-sync-tick';

/**
 * The stored queue's worker. A tick every 15 seconds claims the repositories
 * due a reconcile (`pull_request_repository_sync."dueAt"`, so a lost Redis
 * loses nothing but a tick) and queues each; a reconcile reads one repository's
 * open pull requests again; a refresh reads the one pull request a webhook
 * named. One job at a time: every one of them spends GitHub's budget.
 */
@Processor(QUEUE_NAMES.PULL_REQUEST_SYNC)
export class PullRequestSyncProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(PullRequestSyncProcessor.name);

  constructor(
    private readonly commandBus: CommandBus,
    @InjectQueue(QUEUE_NAMES.PULL_REQUEST_SYNC) private readonly queue: Queue,
    private readonly clock: Clock,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(
      SCHEDULER_ID,
      { every: RECONCILE_TICK_MS },
      { name: TICK_JOB },
    );
  }

  async process(job: Job): Promise<unknown> {
    if (job.name === TICK_JOB) {
      return this.commandBus.execute(
        new ClaimDueReconcilesCommand({ now: this.clock.now().toDate() }),
      );
    }
    if (job.name === RECONCILE_JOB) {
      const data = job.data as ReconcileJobData;
      return this.commandBus.execute(new ReconcilePullRequestsCommand(data));
    }
    if (job.name === REFRESH_JOB) {
      const data = job.data as RefreshJobData;
      return this.commandBus.execute(new RefreshPullRequestCommand(data));
    }
    this.logger.warn({ message: 'Unknown pull-request-sync job', name: job.name });
    return null;
  }
}
