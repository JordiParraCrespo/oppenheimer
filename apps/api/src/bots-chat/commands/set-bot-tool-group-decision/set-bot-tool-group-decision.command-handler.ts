import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { BotId } from '@oppenheimer/shared';
import type { BotLookupPort } from '../../../bots/application/bot-lookup.port';
import { BOT_LOOKUP } from '../../../bots/bots.di-tokens';
import { BotsChatNotFoundError } from '../../application/bots-chat-errors.factory';
import { BotToolboxFactory } from '../../application/tools/bot-toolbox.factory';
import { BOT_TOOL_PERMISSION_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotToolPermissionRepositoryPort } from '../../database/bot-tool-permission.repository.port';
import { groupSettings } from '../../domain/approvals/bot-tool-group.policy';
import { BotToolPermissionEntity } from '../../domain/approvals/bot-tool-permission.entity';
import { permissionsOf, storedNamesOf } from '../../domain/approvals/bot-tool-permission.policy';
import { SetBotToolGroupDecisionCommand } from './set-bot-tool-group-decision.command';

/**
 * One choice for a whole group of a bot's tools: Allow, Ask or Off, or
 * `default` to follow the preset again. It replaces what each tool of the
 * group was set to, in one write, but for the owner's own Ask on a tool decided
 * call by call, which Allow leaves; standing grants stay. The next turn reads it.
 */
@CommandHandler(SetBotToolGroupDecisionCommand)
export class SetBotToolGroupDecisionCommandHandler
  implements ICommandHandler<SetBotToolGroupDecisionCommand, BotId>
{
  constructor(
    @Inject(BOT_LOOKUP) private readonly lookup: BotLookupPort,
    @Inject(BOT_TOOL_PERMISSION_REPOSITORY)
    private readonly settings: BotToolPermissionRepositoryPort,
    private readonly toolbox: BotToolboxFactory,
  ) {}

  async execute({ scope, botId, group, decision }: SetBotToolGroupDecisionCommand): Promise<BotId> {
    const bot = await this.lookup.bot(scope, botId);
    // A tool kept apart per place counts once for each place, as Permissions lists it.
    const tools = this.toolbox
      .listed()
      .filter((listed) => listed.group === group)
      .flatMap(({ definition }) => definition.permissions);
    const held = permissionsOf(await this.settings.findAll(scope, bot.id), []);
    const permissions = groupSettings(tools, decision, held.decisions).map((setting) =>
      BotToolPermissionEntity.decide({
        organizationId: bot.organizationId,
        botId: bot.id,
        ...setting,
        userId: scope.userId,
      }),
    );
    const written = await this.settings.replaceDecisions(
      { organizationId: bot.organizationId, botId: bot.id },
      storedNamesOf(tools.map((tool) => tool.name)),
      permissions,
    );
    if (written === 'missing') throw new BotsChatNotFoundError();
    return bot.id;
  }
}
