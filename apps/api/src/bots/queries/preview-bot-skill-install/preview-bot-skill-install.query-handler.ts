import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { BotLookupResolver } from '../../application/bot-lookup.resolver';
import { type ReadSkill, SkillInstallResolver } from '../../application/skill-install.resolver';
import { PreviewBotSkillInstallQuery } from './preview-bot-skill-install.query';

/** The install dialog's review: the skill read from its source and scanned, nothing written. */
@QueryHandler(PreviewBotSkillInstallQuery)
export class PreviewBotSkillInstallQueryHandler
  implements IQueryHandler<PreviewBotSkillInstallQuery, ReadSkill>
{
  constructor(
    private readonly lookup: BotLookupResolver,
    private readonly install: SkillInstallResolver,
  ) {}

  async execute({ scope, botId, source }: PreviewBotSkillInstallQuery): Promise<ReadSkill> {
    await this.lookup.bot(scope, botId);
    return this.install.read(source);
  }
}
