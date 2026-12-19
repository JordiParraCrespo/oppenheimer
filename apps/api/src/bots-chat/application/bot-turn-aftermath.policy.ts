import { Injectable } from '@nestjs/common';
import type { BotTurnEntity } from '../domain/bot-turn.entity';
import { BotDreamTriggerPolicy } from './bot-dream-trigger.policy';
import { BotSkillReviewTriggerPolicy } from './bot-skill-review-trigger.policy';
import { BotSummaryTriggerPolicy } from './bot-summary-trigger.policy';

/**
 * What a turn's end owes the bot's upkeep, each a job of its own when it is
 * due: the conversation's summary, the memory's dream and the turn's skill
 * review. Each asks on its own and logs its own failure, so one that cannot
 * decide never keeps the others from asking.
 */
@Injectable()
export class BotTurnAftermathPolicy {
  constructor(
    private readonly summaries: BotSummaryTriggerPolicy,
    private readonly dreams: BotDreamTriggerPolicy,
    private readonly skillReviews: BotSkillReviewTriggerPolicy,
  ) {}

  async afterTurn(turn: BotTurnEntity, correlationId: string | null): Promise<void> {
    await this.summaries.afterTurn(turn, correlationId);
    await this.dreams.afterTurn(turn, correlationId);
    await this.skillReviews.afterTurn(turn, correlationId);
  }
}
