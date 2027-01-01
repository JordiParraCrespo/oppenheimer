import { Logger } from '@nestjs/common';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { BotCompletionError } from '@oppenheimer/backend-agents';
import { AppError } from '@oppenheimer/backend-core';
import { VersionConflictException } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { CreateBotSkillCommand } from '../../../bots/commands/create-bot-skill/create-bot-skill.command';
import { UpdateBotSkillCommand } from '../../../bots/commands/update-bot-skill/update-bot-skill.command';
import {
  BotSkillReviewResolver,
  type SkillReview,
} from '../../application/skills/bot-skill-review.resolver';
import { skillReviewChange } from '../../domain/skills/bot-skill-review.policy';
import { isFinalRefusal } from '../../domain/turns/bot-provider-hold.policy';
import { ReviewBotSkillsCommand } from './review-bot-skills.command';

/**
 * A turn's skill review: the change `BotSkillReviewResolver` says to make is
 * checked against the bot's skills as they are once the model has answered
 * (`skillReviewChange`: the bot's own skill only, no secret, a patch that
 * still applies), then written as the bot, as save_skill and patch_skill
 * write, and a fix only over the body it was made on (`expected`), so a
 * person's edit since is never written over. A change refused, or a write the skill commands refuse (the bot
 * keeps its most, a name taken meanwhile), is logged and dropped: the next
 * turn's review reads the skills afresh.
 */
@CommandHandler(ReviewBotSkillsCommand)
export class ReviewBotSkillsCommandHandler
  implements ICommandHandler<ReviewBotSkillsCommand, void>
{
  private readonly logger = new Logger(ReviewBotSkillsCommandHandler.name);

  constructor(
    private readonly reviewer: BotSkillReviewResolver,
    private readonly commandBus: CommandBus,
  ) {}

  async execute({ organizationId, botId, turnId }: ReviewBotSkillsCommand): Promise<void> {
    const review = await this.reviewed(organizationId, botId, turnId);
    if (!review) return;
    const skills = await this.reviewer.skills(review.owner, botId);
    const decided = skillReviewChange(review.plan, skills);
    if (!decided.ok) {
      this.logger.log({
        message: 'A skill review changed nothing',
        botId,
        turnId,
        reason: decided.reason,
      });
      return;
    }
    const { change } = decided;
    try {
      if (change.kind === 'save') {
        await this.commandBus.execute(
          new CreateBotSkillCommand({
            scope: review.owner,
            botId,
            name: change.skill,
            description: change.description,
            body: change.body,
            author: 'bot',
          }),
        );
      } else {
        const skill = skills.find((each) => each.name === change.skill);
        if (!skill) return;
        await this.commandBus.execute(
          new UpdateBotSkillCommand({
            scope: review.owner,
            botId,
            skillId: skill.id,
            change: { body: change.body },
            author: 'bot',
            expected: { body: skill.body, source: 'bot' },
          }),
        );
      }
      this.logger.log({
        message: 'A skill review changed a skill',
        botId,
        turnId,
        action: change.kind,
      });
    } catch (error) {
      if (!(error instanceof AppError) && !(error instanceof VersionConflictException)) throw error;
      this.logger.log({ message: 'A skill review was refused', botId, turnId, code: error.code });
    }
  }

  /**
   * What the review answered; null, and no retry, when the provider refused
   * the request for itself (too long for the model's context, its content)
   * or for the account (a spent quota, a refused key): asking again would
   * pay for the same refusal. A provider that was down throws, and the
   * queue retries; a rate limit is the worker's to delay.
   */
  private async reviewed(
    organizationId: OrganizationId,
    botId: BotId,
    turnId: string,
  ): Promise<SkillReview | null> {
    try {
      return await this.reviewer.review(organizationId, botId, turnId);
    } catch (error) {
      if (!(error instanceof BotCompletionError) || !isFinalRefusal(error.failure)) throw error;
      this.logger.warn({
        message: 'A skill review was refused',
        botId,
        turnId,
        failure: error.failure,
      });
      return null;
    }
  }
}
