import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { BotLookupResolver } from '../../application/bot-lookup.resolver';
import { BOT_SKILL_REPOSITORY } from '../../bots.di-tokens';
import type {
  BotSkillRepositoryPort,
  InstalledSkillRecord,
} from '../../database/bot-skill.repository.port';
import { FindBotSkillOriginsQuery } from './find-bot-skill-origins.query';

/** The bot's installed skills' origins and file lists, by skill id, for the skills' responses. */
@QueryHandler(FindBotSkillOriginsQuery)
export class FindBotSkillOriginsQueryHandler
  implements IQueryHandler<FindBotSkillOriginsQuery, Map<string, InstalledSkillRecord>>
{
  constructor(
    private readonly lookup: BotLookupResolver,
    @Inject(BOT_SKILL_REPOSITORY) private readonly skills: BotSkillRepositoryPort,
  ) {}

  async execute({
    scope,
    botId,
  }: FindBotSkillOriginsQuery): Promise<Map<string, InstalledSkillRecord>> {
    const bot = await this.lookup.bot(scope, botId);
    return this.skills.findInstalled(bot.organizationId, bot.id);
  }
}
