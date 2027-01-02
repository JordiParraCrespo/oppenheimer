import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { BotLookupPort } from '../../../bots/application/bot-lookup.port';
import { BOT_LOOKUP } from '../../../bots/bots.di-tokens';
import { BotToolboxFactory } from '../../application/tools/bot-toolbox.factory';
import {
  BOT_PERMISSION_RULE_REPOSITORY,
  BOT_TOOL_PERMISSION_REPOSITORY,
} from '../../bots-chat.di-tokens';
import type { BotPermissionRuleRepositoryPort } from '../../database/bot-permission-rule.repository.port';
import type { BotToolPermissionRepositoryPort } from '../../database/bot-tool-permission.repository.port';
import { groupRows } from '../../domain/approvals/bot-tool-group.policy';
import {
  type BotPermissionsView,
  permissionsOf,
  toolRows,
} from '../../domain/approvals/bot-tool-permission.policy';
import { FindBotPermissionsQuery } from './find-bot-permissions.query';

/**
 * What a bot may do: each group of tools as one choice, every tool the catalog
 * has, with where it stands for this bot (its owner's setting, else the
 * preset's default), the standing grants and the rules. A bot in another
 * workspace is one that does not exist (`BOTS_001`).
 */
@QueryHandler(FindBotPermissionsQuery)
export class FindBotPermissionsQueryHandler
  implements IQueryHandler<FindBotPermissionsQuery, BotPermissionsView>
{
  constructor(
    @Inject(BOT_LOOKUP) private readonly lookup: BotLookupPort,
    @Inject(BOT_TOOL_PERMISSION_REPOSITORY)
    private readonly settings: BotToolPermissionRepositoryPort,
    @Inject(BOT_PERMISSION_RULE_REPOSITORY) private readonly rules: BotPermissionRuleRepositoryPort,
    private readonly toolbox: BotToolboxFactory,
  ) {}

  async execute({ scope, botId }: FindBotPermissionsQuery): Promise<BotPermissionsView> {
    const bot = await this.lookup.bot(scope, botId);
    const [settings, rules] = await Promise.all([
      this.settings.findAll(scope, bot.id),
      this.rules.findAll(scope, bot.id),
    ]);
    // A tool kept apart per place is a row per place (`sessions_start:cloud`).
    const listed = this.toolbox.listed().flatMap(({ group, definition }) =>
      definition.permissions.map((traits) => ({
        group,
        description: definition.description,
        traits,
      })),
    );
    const rows = toolRows(listed, permissionsOf(settings, rules), bot.permission);
    return {
      preset: bot.permission,
      groups: groupRows(rows),
      rows,
      grants: settings.filter((setting) => setting.subject !== null),
      rules,
    };
  }
}
