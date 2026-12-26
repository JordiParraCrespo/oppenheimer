import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import type { Job } from 'bullmq';
import { BotFollowUpMapper } from '../bot-follow-up.mapper';
import { BotTurnMapper } from '../bot-turn.mapper';
import { WakeOnCheckBackCommand } from '../commands/wake-on-check-back/wake-on-check-back.command';
import { WakeOnFollowUpCommand } from '../commands/wake-on-follow-up/wake-on-follow-up.command';
import { FOLLOW_UP_JOB } from '../domain/follow-ups/bot-follow-up.policy';

/** The job of a look staged before follow-ups were rows; its payload is the look (`CheckBack`). */
const WAKE_ON_CHECK_BACK_JOB = 'wake-on-check-back';

/**
 * The `bot-check-backs` worker: one job per check of a follow-up a bot
 * promised with `check_back`, staged on the outbox to run at its time, and
 * the looks staged before follow-ups were rows, still woken as they were.
 * The queue retries a job that throws (`DURABLE_JOB_OPTIONS`); the turn it
 * queues is keyed by the follow-up and the step, so a retry wakes the bot
 * once.
 */
@Processor(QUEUE_NAMES.BOT_CHECK_BACKS)
export class BotCheckBacksProcessor extends WorkerHost {
  private readonly logger = new Logger(BotCheckBacksProcessor.name);

  constructor(
    private readonly commandBus: CommandBus,
    private readonly mapper: BotTurnMapper,
    private readonly followUps: BotFollowUpMapper,
  ) {
    super();
  }

  async process(job: Job<unknown>): Promise<void> {
    const followUp = job.name === FOLLOW_UP_JOB ? this.followUps.toJob(job.data) : null;
    if (followUp) {
      await this.commandBus.execute(new WakeOnFollowUpCommand({ job: followUp }));
      return;
    }
    const look = job.name === WAKE_ON_CHECK_BACK_JOB ? this.mapper.toCheckBack(job.data) : null;
    if (!look) {
      this.logger.warn({
        message: 'Unknown bot-check-backs job',
        jobName: job.name,
        jobId: job.id,
      });
      return;
    }
    await this.commandBus.execute(new WakeOnCheckBackCommand({ look }));
  }
}
