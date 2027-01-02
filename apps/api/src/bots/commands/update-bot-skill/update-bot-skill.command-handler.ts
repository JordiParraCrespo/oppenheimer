import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import { type AggregateID, VersionConflictException } from '@oppenheimer/backend-ddd';
import {
  BotSkillConflictError,
  BotSkillNameTakenError,
  BotSkillNotFoundError,
} from '../../application/bot-errors.factory';
import { BOT_SKILL_REPOSITORY } from '../../bots.di-tokens';
import type { BotSkillRepositoryPort } from '../../database/bot-skill.repository.port';
import { type BotActor, userActor } from '../../domain/bot.types';
import type { BotSkillEntity } from '../../domain/skills/bot-skill.entity';
import { UpdateBotSkillCommand } from './update-bot-skill.command';

/**
 * Rename, reword, or change who may run a skill; whoever rewords it becomes its
 * source. An edit over a revision that is no longer the skill's is refused.
 */
@CommandHandler(UpdateBotSkillCommand)
export class UpdateBotSkillCommandHandler
  implements ICommandHandler<UpdateBotSkillCommand, AggregateID>
{
  constructor(
    @Inject(BOT_SKILL_REPOSITORY) private readonly skills: BotSkillRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: UpdateBotSkillCommand): Promise<AggregateID> {
    const { scope, botId, skillId, baseRevision } = command;
    const skill = requireFound(
      await this.skills.findOneById(scope, botId, skillId),
      BotSkillNotFoundError,
      { detail: `No skill with id ${skillId}` },
    );
    if (baseRevision !== undefined && skill.changedSince(baseRevision)) {
      throw this.conflict(skill, baseRevision);
    }
    const actor: BotActor = command.author === 'bot' ? { kind: 'bot' } : userActor(scope.userId);
    skill.edit(command.change, actor, this.clock.now().toDate());
    const outcome = await this.skills.save(
      skill,
      baseRevision === undefined
        ? command.expected
        : { ...command.expected, revision: baseRevision },
    );
    if (outcome === 'taken') {
      throw new BotSkillNameTakenError({
        detail: `The bot already has a skill named "${skill.name}"`,
      });
    }
    if (outcome === 'changed' && baseRevision !== undefined) {
      // Written between the read above and the save: read again for the revision it is at.
      const now = requireFound(
        await this.skills.findOneById(scope, botId, skillId),
        BotSkillNotFoundError,
      );
      throw this.conflict(now, baseRevision);
    }
    if (outcome === 'changed') {
      throw new VersionConflictException(`Skill "${skill.name}" changed since it was read`);
    }
    if (outcome === 'missing') throw new BotSkillNotFoundError();
    return skill.id;
  }

  private conflict(skill: BotSkillEntity, baseRevision: number): Error {
    return new BotSkillConflictError({
      detail: `Skill "${skill.name}" is at revision ${skill.revision}, not ${baseRevision}`,
      extensions: { revision: skill.revision },
    });
  }
}
