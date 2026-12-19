import { Injectable } from '@nestjs/common';
import { OutboxService } from '@oppenheimer/backend-ddd';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import type { BotSkillReviewsPort, SkillReviewDue } from './bot-skill-reviews.port';

/** The job that reviews a turn's skills; its payload is `{ organizationId, botId, turnId }`. */
export const REVIEW_BOT_SKILLS_JOB = 'review-bot-skills';

/**
 * A skill review as a job on the `bot-dreams` queue, beside the dream: both
 * are a bot's own model reading back its work while nobody waits on it.
 */
@Injectable()
export class OutboxBotSkillReviewsAdapter implements BotSkillReviewsPort {
  constructor(private readonly outbox: OutboxService) {}

  async stage(review: SkillReviewDue, correlationId: string | null): Promise<void> {
    await this.outbox.transaction((manager) =>
      this.outbox.stageJob(manager, {
        queue: QUEUE_NAMES.BOT_DREAMS,
        jobName: REVIEW_BOT_SKILLS_JOB,
        payload: { ...review },
        reason: `bot ${review.botId}: turn ${review.turnId} called tools; review its skills`,
        aggregateId: review.turnId,
        correlationId,
      }),
    );
  }
}
