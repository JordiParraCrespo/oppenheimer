import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import { DelayedError, type Job } from 'bullmq';
import {
  RunApprovedCallCommand,
  type RunApprovedCallOutcome,
} from '../commands/run-approved-call/run-approved-call.command';
import { RUN_APPROVED_CALL_JOB } from '../database/bot-approval.repository';

/**
 * The `bot-approvals` worker: one job per approved call, staged on the outbox
 * in the same transaction as the yes. The queue retries a job that throws
 * (`DURABLE_JOB_OPTIONS`); the call is keyed by its approval, or claimed before
 * an outside write that takes no key, and its result is written once, so a
 * retry has no second effect. A job that finds another worker in the middle of
 * that write comes back once it must have ended, without spending an attempt.
 */
@Processor(QUEUE_NAMES.BOT_APPROVALS)
export class BotApprovalsProcessor extends WorkerHost {
  private readonly logger = new Logger(BotApprovalsProcessor.name);

  constructor(private readonly commandBus: CommandBus) {
    super();
  }

  async process(job: Job<{ approvalId?: string; by?: string }>, token?: string): Promise<void> {
    if (job.name !== RUN_APPROVED_CALL_JOB || !job.data.approvalId) {
      this.logger.warn({ message: 'Unknown bot-approvals job', jobName: job.name, jobId: job.id });
      return;
    }
    const { comeBackAt } = await this.commandBus.execute<
      RunApprovedCallCommand,
      RunApprovedCallOutcome
    >(new RunApprovedCallCommand({ approvalId: job.data.approvalId, by: job.data.by ?? '' }));
    if (!comeBackAt) return;
    await job.moveToDelayed(comeBackAt.getTime(), token);
    throw new DelayedError();
  }
}
