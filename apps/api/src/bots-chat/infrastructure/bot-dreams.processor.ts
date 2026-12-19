import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { LlmRateLimitError } from '@oppenheimer/backend-llm';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import { DelayedError, type Job } from 'bullmq';
import { CurateBotSkillsCommand } from '../commands/curate-bot-skills/curate-bot-skills.command';
import { DreamBotMemoryCommand } from '../commands/dream-bot-memory/dream-bot-memory.command';
import { ReviewBotSkillsCommand } from '../commands/review-bot-skills/review-bot-skills.command';
import {
  CURATE_BOT_SKILLS_JOB,
  DREAM_BOT_MEMORY_JOB,
} from '../database/bot-memory-dream.repository';
import { summaryRetryAt } from '../domain/bot-summary.policy';
import { REVIEW_BOT_SKILLS_JOB } from './outbox-bot-skill-reviews.adapter';

/**
 * The `bot-dreams` worker: one job per dream of a bot's memory, staged on the
 * outbox when a turn ends past the trigger or the owner asks, and one per
 * turn owed a skill review (`REVIEW_BOT_SKILLS_JOB`), and one per day a bot's
 * skills are curated (`CURATE_BOT_SKILLS_JOB`), the dream's second half. The queue retries
 * a job that throws (a model that failed); the write is refused when the memory
 * changed since the dream read it, so a retry or a second job never writes over
 * a newer memory. A rate limit on the workspace's key delays this job alone
 * until the reset, spending no attempt, as the summary worker does.
 */
@Processor(QUEUE_NAMES.BOT_DREAMS)
export class BotDreamsProcessor extends WorkerHost {
  private readonly logger = new Logger(BotDreamsProcessor.name);

  constructor(private readonly commandBus: CommandBus) {
    super();
  }

  async process(
    job: Job<{ organizationId?: string; botId?: string; force?: boolean; turnId?: string }>,
    token?: string,
  ): Promise<void> {
    const command = commandOf(job);
    if (!command) {
      this.logger.warn({ message: 'Unknown bot-dreams job', jobName: job.name, jobId: job.id });
      return;
    }
    const { botId } = job.data;
    try {
      await this.commandBus.execute(command);
    } catch (error) {
      if (!(error instanceof LlmRateLimitError)) throw error;
      const retryAt = summaryRetryAt(error.resetAt, new Date());
      this.logger.warn({
        message: 'A bot-dreams job was refused for rate; delayed until the reset',
        jobName: job.name,
        botId,
        retryAt: retryAt.toISOString(),
      });
      await job.moveToDelayed(retryAt.getTime(), token);
      throw new DelayedError();
    }
  }
}

/** The command a `bot-dreams` job runs, by its name; null for a job this worker does not know. */
function commandOf(
  job: Job<{ organizationId?: string; botId?: string; force?: boolean; turnId?: string }>,
): DreamBotMemoryCommand | ReviewBotSkillsCommand | CurateBotSkillsCommand | null {
  const { organizationId, botId, force, turnId } = job.data;
  if (!organizationId || !botId) return null;
  if (job.name === DREAM_BOT_MEMORY_JOB) {
    return new DreamBotMemoryCommand({ organizationId, botId, force: force === true });
  }
  if (job.name === CURATE_BOT_SKILLS_JOB)
    return new CurateBotSkillsCommand({ organizationId, botId });
  if (job.name === REVIEW_BOT_SKILLS_JOB && turnId) {
    return new ReviewBotSkillsCommand({ organizationId, botId, turnId });
  }
  return null;
}
