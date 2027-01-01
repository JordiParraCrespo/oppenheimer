import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { CommandBus, type ICommand } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { type BotId, type OrganizationId, QUEUE_NAMES } from '@oppenheimer/shared';
import { DelayedError, type Job } from 'bullmq';
import { dreamJobOutcome } from '../application/memory/model-job-outcome.policy';
import { CurateBotSkillsCommand } from '../commands/curate-bot-skills/curate-bot-skills.command';
import { DreamBotMemoryCommand } from '../commands/dream-bot-memory/dream-bot-memory.command';
import { ReviewBotSkillsCommand } from '../commands/review-bot-skills/review-bot-skills.command';
import {
  CURATE_BOT_SKILLS_JOB,
  DREAM_BOT_MEMORY_JOB,
} from '../database/bot-memory-dream.repository';
import { REVIEW_BOT_SKILLS_JOB } from './outbox-bot-skill-reviews.adapter';

/**
 * The `bot-dreams` worker: one job per dream of a bot's memory, staged on the
 * outbox when a turn ends past the trigger or the owner asks, and one per
 * turn owed a skill review (`REVIEW_BOT_SKILLS_JOB`), and one per day a bot's
 * skills are curated (`CURATE_BOT_SKILLS_JOB`), the dream's second half. The queue retries
 * a job that throws (a model that failed); the write is refused when the memory
 * changed since the dream read it, so a retry or a second job never writes over
 * a newer memory. What a job the provider refused comes to is
 * `dreamJobOutcome`'s: a rate limit on the
 * workspace's key delays this job alone until the reset, spending no attempt,
 * and a final refusal ends it with no retry and no report. The skill
 * review and the curation end themselves on one, and log what they left undone.
 */
@Processor(QUEUE_NAMES.BOT_DREAMS)
export class BotDreamsProcessor extends WorkerHost {
  private readonly logger = new Logger(BotDreamsProcessor.name);

  constructor(
    private readonly commandBus: CommandBus,
    private readonly clock: Clock,
  ) {
    super();
  }

  async process(job: Job<BotDreamsJobData>, token?: string): Promise<void> {
    const command = commandOf(job);
    if (!command) {
      this.logger.warn({ message: 'Unknown bot-dreams job', jobName: job.name, jobId: job.id });
      return;
    }
    const { botId } = job.data;
    try {
      await this.commandBus.execute(command);
    } catch (error) {
      const outcome = dreamJobOutcome(error, this.clock.now().toDate());
      switch (outcome.kind) {
        case 'retry':
          throw error;
        case 'end':
          this.logger.warn({
            message: 'A bot-dreams job was refused for good; not tried again',
            jobName: job.name,
            botId,
            failure: outcome.failure,
          });
          return;
        case 'delay':
          this.logger.warn({
            message: 'A bot-dreams job was refused for rate; delayed until the reset',
            jobName: job.name,
            botId,
            retryAt: outcome.until.toISOString(),
          });
          await job.moveToDelayed(outcome.until.getTime(), token);
          throw new DelayedError();
      }
    }
  }
}

/** What a `bot-dreams` job carries; each job reads the fields its command needs. */
type BotDreamsJobData = {
  organizationId?: OrganizationId;
  botId?: BotId;
  force?: boolean;
  turnId?: string;
};

/**
 * Each `bot-dreams` job by its name, and the command it runs: null when the
 * payload lacks what that command needs. A job on this queue is a row here.
 */
const COMMANDS: Record<string, (data: BotDreamsJobData) => ICommand | null> = {
  [DREAM_BOT_MEMORY_JOB]: ({ organizationId, botId, force }) =>
    organizationId && botId
      ? new DreamBotMemoryCommand({ organizationId, botId, force: force === true })
      : null,
  [CURATE_BOT_SKILLS_JOB]: ({ organizationId, botId }) =>
    organizationId && botId ? new CurateBotSkillsCommand({ organizationId, botId }) : null,
  [REVIEW_BOT_SKILLS_JOB]: ({ organizationId, botId, turnId }) =>
    organizationId && botId && turnId
      ? new ReviewBotSkillsCommand({ organizationId, botId, turnId })
      : null,
};

/** The command a `bot-dreams` job runs; null for a job this worker does not know. */
function commandOf(job: Job<BotDreamsJobData>): ICommand | null {
  return Object.hasOwn(COMMANDS, job.name) ? COMMANDS[job.name](job.data) : null;
}
