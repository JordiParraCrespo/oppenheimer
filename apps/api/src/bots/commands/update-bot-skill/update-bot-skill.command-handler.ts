import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { BOT_SKILLS_MAX } from '@oppenheimer/shared';
import { BOT_SKILL_REPOSITORY } from '../../bots.di-tokens';
import type { BotSkillRepositoryPort } from '../../database/bot-skill.repository.port';
import { type BotActor, userActor } from '../../domain/bot.types';
import { BotErrors } from '../../domain/bots.errors';
import { UpdateBotSkillCommand } from './update-bot-skill.command';

/**
 * Rename, reword, pin, archive or restore a skill; whoever rewords it becomes
 * its source. A restore counts toward the bot's cap again (`SKILLS_FULL`).
 */
@CommandHandler(UpdateBotSkillCommand)
export class UpdateBotSkillCommandHandler
  implements ICommandHandler<UpdateBotSkillCommand, AggregateID>
{
  constructor(@Inject(BOT_SKILL_REPOSITORY) private readonly skills: BotSkillRepositoryPort) {}

  async execute(command: UpdateBotSkillCommand): Promise<AggregateID> {
    const { scope, botId, skillId } = command;
    const skill = requireFound(
      await this.skills.findOneById(scope, botId, skillId),
      BotErrors.SKILL_NOT_FOUND,
      { detail: `No skill with id ${skillId}` },
    );
    const actor: BotActor = command.author === 'bot' ? { kind: 'bot' } : userActor(scope.userId);
    const wasArchived = skill.archived;
    skill.edit(command.change, actor);
    // Brought back, it counts toward the cap again.
    const restoring = wasArchived && !skill.archived ? { max: BOT_SKILLS_MAX } : undefined;
    const outcome = await this.skills.save(skill, command.expected, restoring);
    if (outcome === 'full') {
      throw new AppError(BotErrors.SKILLS_FULL, {
        detail: `A bot keeps at most ${BOT_SKILLS_MAX} skills in use; archive or delete one first`,
      });
    }
    if (outcome === 'taken') {
      throw new AppError(BotErrors.SKILL_NAME_TAKEN, {
        detail: `The bot already has a skill named "${skill.name}"`,
      });
    }
    if (outcome === 'missing') throw new AppError(BotErrors.SKILL_NOT_FOUND);
    return skill.id;
  }
}
