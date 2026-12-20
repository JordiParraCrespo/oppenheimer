import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import { BotLookupResolver } from '../../application/bot-lookup.resolver';
import { BOT_SKILL_REPOSITORY } from '../../bots.di-tokens';
import type {
  BotSkillRepositoryPort,
  InstalledSkillRecord,
} from '../../database/bot-skill.repository.port';
import type { BotSkillEntity } from '../../domain/bot-skill.entity';
import { BotErrors } from '../../domain/bots.errors';
import { FindInstalledBotSkillQuery } from './find-installed-bot-skill.query';

export interface InstalledBotSkill {
  skill: BotSkillEntity;
  /** Null for a skill written here. */
  installed: InstalledSkillRecord | null;
}

/** A skill as a write answers it: the row, and its origin and files when it was installed. */
@QueryHandler(FindInstalledBotSkillQuery)
export class FindInstalledBotSkillQueryHandler
  implements IQueryHandler<FindInstalledBotSkillQuery, InstalledBotSkill>
{
  constructor(
    private readonly lookup: BotLookupResolver,
    @Inject(BOT_SKILL_REPOSITORY) private readonly skills: BotSkillRepositoryPort,
  ) {}

  async execute({ scope, botId, skillId }: FindInstalledBotSkillQuery): Promise<InstalledBotSkill> {
    const bot = await this.lookup.bot(scope, botId);
    const skill = requireFound(
      await this.skills.findOneById(scope, botId, skillId),
      BotErrors.SKILL_NOT_FOUND,
      { detail: `No skill with id ${skillId}` },
    );
    const installed = await this.skills.findInstalled(bot.organizationId, bot.id);
    return { skill, installed: installed.get(skill.id) ?? null };
  }
}
