import { Injectable } from '@nestjs/common';
import { Clock, Duration } from '@oppenheimer/backend-core';
import { OutboxService } from '@oppenheimer/backend-ddd';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import { BOT_SKILL_REVIEW_DELAY_MS } from '../domain/skills/bot-skill-review.policy';
import type { BotSkillReviewsPort, SkillReviewDue } from './bot-skill-reviews.port';

/** The job that reviews a turn's skills; its payload is `{ organizationId, botId, turnId }`. */
export const REVIEW_BOT_SKILLS_JOB = 'review-bot-skills';

/**
 * A skill review as a job on the `bot-dreams` queue, beside the dream: both
 * are a bot's own model reading back its work while nobody waits on it. It
 * waits `BOT_SKILL_REVIEW_DELAY_MS`, so a newer turn that ends meanwhile is
 * the one reviewed (`shouldReviewSkills`).
 */
@Injectable()
export class OutboxBotSkillReviewsAdapter implements BotSkillReviewsPort {
  constructor(
    private readonly outbox: OutboxService,
    private readonly clock: Clock,
  ) {}

  async stage(review: SkillReviewDue, correlationId: string | null): Promise<void> {
    await this.outbox.transaction((manager) =>
      this.outbox.stageJob(manager, {
        queue: QUEUE_NAMES.BOT_DREAMS,
        jobName: REVIEW_BOT_SKILLS_JOB,
        payload: { ...review },
        reason: `bot ${review.botId}: turn ${review.turnId} ended; review its skills once the chat is quiet`,
        aggregateId: review.turnId,
        correlationId,
        availableAt: this.clock
          .now()
          .add(Duration.milliseconds(BOT_SKILL_REVIEW_DELAY_MS))
          .toDate(),
      }),
    );
  }
}
