import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { AppError, requireFound } from '@oppenheimer/backend-core';
import { BotLookupResolver } from '../../application/bot-lookup.resolver';
import { BOT_SKILL_REPOSITORY } from '../../bots.di-tokens';
import type { BotSkillRepositoryPort } from '../../database/bot-skill.repository.port';
import type { SkillPackageFile } from '../../domain/bot-skill-package.policy';
import { BotErrors } from '../../domain/bots.errors';
import { FindBotSkillFileQuery } from './find-bot-skill-file.query';

/** One file an installed skill brought with it, its text as installed. */
@QueryHandler(FindBotSkillFileQuery)
export class FindBotSkillFileQueryHandler
  implements IQueryHandler<FindBotSkillFileQuery, SkillPackageFile>
{
  constructor(
    private readonly lookup: BotLookupResolver,
    @Inject(BOT_SKILL_REPOSITORY) private readonly skills: BotSkillRepositoryPort,
  ) {}

  async execute({ scope, botId, skillId, path }: FindBotSkillFileQuery): Promise<SkillPackageFile> {
    await this.lookup.bot(scope, botId);
    const skill = requireFound(
      await this.skills.findOneById(scope, botId, skillId),
      BotErrors.SKILL_NOT_FOUND,
      { detail: `No skill with id ${skillId}` },
    );
    const file = await this.skills.findFile(skill.organizationId, skill.id, path);
    if (!file) {
      throw new AppError(BotErrors.SKILL_FILE_NOT_FOUND, {
        detail: `The skill has no file at ${path}`,
      });
    }
    return file;
  }
}
