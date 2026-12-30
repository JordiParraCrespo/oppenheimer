import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import { type AggregateID, VersionConflictException } from '@oppenheimer/backend-ddd';
import {
  BotSkillNameTakenError,
  BotSkillNotFoundError,
} from '../../application/bot-errors.factory';
import { BOT_SKILL_REPOSITORY } from '../../bots.di-tokens';
import type { BotSkillRepositoryPort } from '../../database/bot-skill.repository.port';
import { type BotActor, userActor } from '../../domain/bot.types';
import { UpdateBotSkillCommand } from './update-bot-skill.command';

/** Rename, reword, or change who may run a skill; whoever rewords it becomes its source. */
@CommandHandler(UpdateBotSkillCommand)
export class UpdateBotSkillCommandHandler
  implements ICommandHandler<UpdateBotSkillCommand, AggregateID>
{
  constructor(@Inject(BOT_SKILL_REPOSITORY) private readonly skills: BotSkillRepositoryPort) {}

  async execute(command: UpdateBotSkillCommand): Promise<AggregateID> {
    const { scope, botId, skillId } = command;
    const skill = requireFound(
      await this.skills.findOneById(scope, botId, skillId),
      BotSkillNotFoundError,
      { detail: `No skill with id ${skillId}` },
    );
    const actor: BotActor = command.author === 'bot' ? { kind: 'bot' } : userActor(scope.userId);
    skill.edit(command.change, actor);
    const outcome = await this.skills.save(skill, command.expected);
    if (outcome === 'taken') {
      throw new BotSkillNameTakenError({
        detail: `The bot already has a skill named "${skill.name}"`,
      });
    }
    if (outcome === 'changed') {
      throw new VersionConflictException(`Skill "${skill.name}" changed since it was read`);
    }
    if (outcome === 'missing') throw new BotSkillNotFoundError();
    return skill.id;
  }
}
