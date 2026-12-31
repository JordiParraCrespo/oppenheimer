import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import type { Job } from 'bullmq';
import type { SessionIdleCheck } from '../application/activity/session-idle-checks.port';
import { CheckSessionIdleCommand } from '../commands/check-session-idle/check-session-idle.command';
import { CHECK_SESSION_IDLE_JOB } from './outbox-session-idle-checks.adapter';

/**
 * Runs unattended checks staged on the outbox. Stale epochs are
 * no-ops inside `CheckSessionIdleCommandHandler`. A check that fails throws, so
 * BullMQ retries it; what it announces is the outbox's to deliver.
 */
@Processor(QUEUE_NAMES.SESSION_IDLE_CHECKS)
export class SessionIdleChecksProcessor extends WorkerHost {
  private readonly logger = new Logger(SessionIdleChecksProcessor.name);

  constructor(private readonly commandBus: CommandBus) {
    super();
  }

  async process(job: Job<Partial<SessionIdleCheck>>): Promise<void> {
    const { sessionId, organizationId, activitySeq } = job.data;
    if (
      job.name !== CHECK_SESSION_IDLE_JOB ||
      !sessionId ||
      !organizationId ||
      !Number.isInteger(activitySeq)
    ) {
      this.logger.warn({
        message: 'Unknown session-idle-checks job',
        jobName: job.name,
        jobId: job.id,
      });
      return;
    }
    await this.commandBus.execute(
      new CheckSessionIdleCommand({
        sessionId,
        organizationId,
        activitySeq: activitySeq as number,
      }),
    );
  }
}
