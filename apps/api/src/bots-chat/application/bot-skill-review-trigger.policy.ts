import { Inject, Injectable, Logger } from '@nestjs/common';
import { BOT_ATTENDED_ORIGINS, type BotTurnOrigin } from '@oppenheimer/shared';
import { BOT_REPOSITORY } from '../../bots/bots.di-tokens';
import type { BotRepositoryPort } from '../../bots/database/bot.repository.port';
import { BOT_MESSAGE_REPOSITORY, BOT_SKILL_REVIEWS } from '../bots-chat.di-tokens';
import type { BotMessageRepositoryPort } from '../database/bot-message.repository.port';
import type { BotTurnEntity } from '../domain/bot-turn.entity';
import type { BotSkillReviewsPort } from '../infrastructure/bot-skill-reviews.port';

/**
 * After a turn ends: whether it could be worth a skill review, and if so a
 * job that decides on the conversation it reads (`shouldReviewSkills`) before
 * it spends a model call. Only a turn that completed, that a person was
 * waiting on and that was the owner's (never a contact's), of a bot that
 * learns on its own, and that called a tool: a turn of words alone did no
 * work to keep. The turn has ended when this runs, so a failure here is
 * logged and nothing more.
 */
@Injectable()
export class BotSkillReviewTriggerPolicy {
  private readonly logger = new Logger(BotSkillReviewTriggerPolicy.name);

  constructor(
    @Inject(BOT_REPOSITORY) private readonly bots: BotRepositoryPort,
    @Inject(BOT_MESSAGE_REPOSITORY) private readonly messages: BotMessageRepositoryPort,
    @Inject(BOT_SKILL_REVIEWS) private readonly reviews: BotSkillReviewsPort,
  ) {}

  /** Whether a review was staged. */
  async afterTurn(turn: BotTurnEntity, correlationId: string | null): Promise<boolean> {
    if (turn.status !== 'completed' || turn.contact || !isAttended(turn.origin)) return false;
    try {
      const bot = await this.bots.findForTurn(turn.organizationId, turn.botId);
      if (bot.isNone() || !bot.unwrap().learnAutomatically) return false;
      if (!(await this.messages.turnCalledTools(turn.organizationId, turn.id))) return false;
      await this.reviews.stage(
        { organizationId: turn.organizationId, botId: turn.botId, turnId: turn.id },
        correlationId,
      );
      return true;
    } catch (error) {
      this.logger.warn({
        message: 'Could not decide whether a bot turn needs a skill review',
        turnId: turn.id,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }
}

function isAttended(origin: BotTurnOrigin): boolean {
  return (BOT_ATTENDED_ORIGINS as readonly BotTurnOrigin[]).includes(origin);
}
