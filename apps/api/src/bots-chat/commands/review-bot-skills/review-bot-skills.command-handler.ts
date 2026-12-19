import { Logger } from '@nestjs/common';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import { CreateBotSkillCommand } from '../../../bots/commands/create-bot-skill/create-bot-skill.command';
import { UpdateBotSkillCommand } from '../../../bots/commands/update-bot-skill/update-bot-skill.command';
import { BotSkillReviewResolver } from '../../application/bot-skill-review.resolver';
import { skillReviewChange } from '../../domain/bot-skill-review.policy';
import { ReviewBotSkillsCommand } from './review-bot-skills.command';

/**
 * A turn's skill review: the change `BotSkillReviewResolver` says to make is
 * checked against the bot's skills as they are once the model has answered
 * (`skillReviewChange`: the bot's own skill only, no secret, a patch that
 * still applies), then written as the bot, as save_skill and patch_skill
 * write. A change refused, or a write the skill commands refuse (the bot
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
    const review = await this.reviewer.review(organizationId, botId, turnId);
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
      if (!(error instanceof AppError)) throw error;
      this.logger.log({ message: 'A skill review was refused', botId, turnId, code: error.code });
    }
  }
}
