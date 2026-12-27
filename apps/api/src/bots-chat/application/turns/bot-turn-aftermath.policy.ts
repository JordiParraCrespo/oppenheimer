import { Injectable } from '@nestjs/common';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import { BotDreamTriggerPolicy } from '../memory/bot-dream-trigger.policy';
import { BotSummaryTriggerPolicy } from '../memory/bot-summary-trigger.policy';
import { BotSkillReviewTriggerPolicy } from '../skills/bot-skill-review-trigger.policy';

/**
 * What a turn's end owes the bot's upkeep, each a job of its own when it is
 * due: the conversation's summary, the memory's dream and the turn's skill
 * review. Each asks on its own and logs its own failure, so they run side by
 * side: the close waits for the slowest, and one that cannot decide never
 * keeps the others from asking.
 */
@Injectable()
export class BotTurnAftermathPolicy {
  constructor(
    private readonly summaries: BotSummaryTriggerPolicy,
    private readonly dreams: BotDreamTriggerPolicy,
    private readonly skillReviews: BotSkillReviewTriggerPolicy,
  ) {}

  async afterTurn(turn: BotTurnEntity, correlationId: string | null): Promise<void> {
    const triggers = [this.summaries, this.dreams, this.skillReviews];
    await Promise.all(triggers.map((trigger) => trigger.afterTurn(turn, correlationId)));
  }
}
