import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { AccessScope } from '@oppenheimer/backend-authz';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { type BotId, WHATSAPP_CHAT_GRANTS_MAX } from '@oppenheimer/shared';
import { z } from 'zod';
import type { BotListFilter, BotListPage } from '../../../bots/database/bot.repository.port';
import type { BotEntity } from '../../../bots/domain/bot.entity';
import { FindBotsQuery } from '../../../bots/queries/find-bots/find-bots.query';
import { AllowWhatsappChatCommand } from '../../../whatsapp/commands/allow-whatsapp-chat/allow-whatsapp-chat.command';
import { RevokeWhatsappChatCommand } from '../../../whatsapp/commands/revoke-whatsapp-chat/revoke-whatsapp-chat.command';
import type { WhatsappChatGrantEntity } from '../../../whatsapp/domain/whatsapp-chat-grant.entity';
import { FindWhatsappChatGrantsQuery } from '../../../whatsapp/queries/find-whatsapp-chat-grants/find-whatsapp-chat-grants.query';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import {
  type BotToolArea,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
} from '../tools/bot-tool.factory';
import {
  whatsappAccountInput as account,
  BotWhatsappAccountsResolver,
  whatsappChatInput as chat,
} from './bot-whatsapp-accounts.resolver';
import {
  describeWhatsappAccount,
  describeWhatsappGrant,
  describeWhatsappTarget,
  fenceWhatsapp,
  WHATSAPP_UNTRUSTED_NOTE,
  whatsappTargetOfGrant,
} from './bot-whatsapp-text.policy';

/**
 * The turns offered the tools that change who may talk on a number: the
 * owner's console chat with the bot, and the owner's own chat with the
 * number. Never a group's or a contact's turn, nor one nobody is waiting on.
 */
const OWNER_CHAT_ORIGINS = ['message', 'whatsapp'] as const;

/** What `allow_whatsapp_chat` takes for the number's default bot. */
const DEFAULT_BOT = 'default';

/**
 * Who may talk to the owner's bots on their WhatsApp numbers besides them:
 * the groups and people each number allows, and the bot that answers each.
 * Listing is open to the owner's turns; allowing and revoking only to the
 * owner's own (`ownerOnlyOn`), so nothing someone else wrote allows a chat.
 */
@Injectable()
export class BotWhatsappGrantToolsFactory implements BotToolArea {
  readonly group = 'whatsapp' as const;

  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
    private readonly accounts: BotWhatsappAccountsResolver,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [this.listAllowed(), this.allow(), this.revoke()];
  }

  private listAllowed(): BotToolDefinition {
    return defineBotTool({
      name: 'list_whatsapp_allowed_chats',
      readOnly: true,
      scope: 'whatsapp:read',
      description: promptText('whatsapp/tools-grants.list-whatsapp-allowed-chats'),
      input: z.object({ account: account.optional() }),
      run: async (input, context) => {
        const chosen = await this.accounts.one(context.owner, input.account);
        const grants = await this.grants(context.owner, chosen.account.id);
        const header = describeWhatsappAccount(chosen.account, chosen.hostOnline);
        if (grants.length === 0)
          return promptText('whatsapp/tools-grants.list-whatsapp-allowed-chats-none', { header });
        const names = await this.botNames(context.owner, grants);
        return [
          `${header}, ${grants.length} allowed chat(s). ${WHATSAPP_UNTRUSTED_NOTE}`,
          fenceWhatsapp(grants.map((grant) => describeWhatsappGrant(grant, names)).join('\n')),
        ].join('\n');
      },
    });
  }

  private allow(): BotToolDefinition {
    return defineBotTool({
      name: 'allow_whatsapp_chat',
      scope: 'whatsapp:write',
      ownerOnlyOn: OWNER_CHAT_ORIGINS,
      description: promptText('whatsapp/tools-grants.allow-whatsapp-chat', {
        chatGrantsMax: String(WHATSAPP_CHAT_GRANTS_MAX),
      }),
      input: z.object({
        account: account.optional(),
        chat: chat.describe(promptText('whatsapp/tools-grants.allow-whatsapp-chat-chat')),
        bot: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .optional()
          .describe(
            promptText('whatsapp/tools-grants.allow-whatsapp-chat-bot', {
              defaultBot: DEFAULT_BOT,
            }),
          ),
      }),
      run: async (input, context) => {
        const chosen = await this.accounts.one(context.owner, input.account);
        const botId = await this.botIdOf(context.owner, input.bot);
        const grantId = await this.commandBus.execute<AllowWhatsappChatCommand, AggregateID>(
          new AllowWhatsappChatCommand({
            scope: context.owner,
            accountId: chosen.account.id,
            chat: input.chat,
            botId,
            grantedByBotId: context.botId,
          }),
        );
        const grant = (await this.grants(context.owner, chosen.account.id)).find(
          (item) => item.id === grantId,
        );
        if (!grant)
          throw new BotToolRefusal(
            promptText('whatsapp/tools-grants.allow-whatsapp-chat-not-read-back'),
          );
        const names = await this.botNames(context.owner, [grant]);
        return `Allowed on "${chosen.account.label}": ${describeWhatsappGrant(grant, names)}.`;
      },
    });
  }

  private revoke(): BotToolDefinition {
    return defineBotTool({
      name: 'revoke_whatsapp_chat',
      scope: 'whatsapp:write',
      ownerOnlyOn: OWNER_CHAT_ORIGINS,
      description: promptText('whatsapp/tools-grants.revoke-whatsapp-chat'),
      input: z.object({
        account: account.optional(),
        chat: chat.describe(promptText('whatsapp/tools-grants.revoke-whatsapp-chat-chat')),
      }),
      run: async (input, context) => {
        const chosen = await this.accounts.one(context.owner, input.account);
        const grants = await this.grants(context.owner, chosen.account.id);
        const grant = pickGrant(grants, input.chat);
        await this.commandBus.execute(
          new RevokeWhatsappChatCommand({
            scope: context.owner,
            accountId: chosen.account.id,
            grantId: grant.id,
          }),
        );
        return promptText('whatsapp/tools-grants.revoke-whatsapp-chat-answer', {
          label: chosen.account.label,
          chat: describeWhatsappTarget(whatsappTargetOfGrant(grant)),
        });
      },
    });
  }

  private grants(owner: AccessScope, accountId: string): Promise<WhatsappChatGrantEntity[]> {
    return this.queryBus.execute<FindWhatsappChatGrantsQuery, WhatsappChatGrantEntity[]>(
      new FindWhatsappChatGrantsQuery({ scope: owner, accountId }),
    );
  }

  /**
   * The person's bots of these ids, read by id: the names a grant's line puts
   * beside the bot that answers it and the one that allowed it.
   */
  private async botNames(
    owner: AccessScope,
    grants: readonly WhatsappChatGrantEntity[],
  ): Promise<ReadonlyMap<string, string>> {
    const ids = [...new Set(grants.flatMap((grant) => [grant.botId, grant.grantedByBotId]))].filter(
      (id): id is BotId => typeof id === 'string',
    );
    if (ids.length === 0) return new Map();
    const bots = await this.ownBots(owner, { ids }, ids.length);
    return new Map(bots.items.map((bot) => [bot.id, bot.name]));
  }

  /** The bot a call named: undefined when none, null for the number's default, else its id. */
  private async botIdOf(owner: AccessScope, wanted: string | undefined) {
    if (!wanted) return undefined;
    if (wanted.trim().toLowerCase() === DEFAULT_BOT) return null;
    return (await this.ownBot(owner, wanted)).id;
  }

  /**
   * One of the person's bots by its id, or by its name as `comparableBotName`
   * compares it. Both are asked of the database, never of a capped list: a
   * bot past any page is found, and two bots of one name are always seen as two.
   */
  private async ownBot(owner: AccessScope, wanted: string): Promise<BotEntity> {
    const trimmed = wanted.trim();
    const id = z.uuid().brand<'BotId'>().safeParse(trimmed);
    if (id.success) {
      const byId = await this.ownBots(owner, { ids: [id.data] }, 1);
      if (byId.items[0]) return byId.items[0];
    }
    const named = await this.ownBots(owner, { names: [trimmed] }, 2);
    if (named.total === 1 && named.items[0]) return named.items[0];
    if (named.total > 1)
      throw new BotToolRefusal(promptText('whatsapp/tools-grants.bot-name-ambiguous', { wanted }));
    const some = await this.ownBots(owner, {}, BOTS_NAMED_MAX);
    const listed = some.items.map((bot) => `"${bot.name}"`);
    const more = some.total - some.items.length;
    throw new BotToolRefusal(
      promptText('whatsapp/tools-grants.bot-not-found', {
        wanted,
        listed: [...listed, ...(more > 0 ? [`and ${more} more`] : [])].join(', ') || 'none',
      }),
    );
  }

  /** The bots the person made in this workspace that `filter` keeps: only those answer on their numbers. */
  private ownBots(
    owner: AccessScope,
    filter: Pick<BotListFilter, 'ids' | 'names'>,
    limit: number,
  ): Promise<BotListPage> {
    return this.queryBus.execute<FindBotsQuery, BotListPage>(
      new FindBotsQuery({
        scope: owner,
        filter: { ...filter, createdByUserId: owner.userId },
        limit,
      }),
    );
  }
}

/** How many of the person's bots a refusal names when the bot asked for is none of them. */
const BOTS_NAMED_MAX = 25;

/** An allowed chat by its chat id or its name, ignoring case. */
function pickGrant(
  grants: readonly WhatsappChatGrantEntity[],
  wanted: string,
): WhatsappChatGrantEntity {
  const needle = wanted.trim().toLowerCase();
  const byId = grants.find((grant) => grant.chatId === wanted.trim());
  if (byId) return byId;
  const named = grants.filter((grant) => grant.chatName?.trim().toLowerCase() === needle);
  if (named.length === 1 && named[0]) return named[0];
  if (named.length > 1)
    throw new BotToolRefusal(promptText('whatsapp/tools-grants.chat-name-ambiguous', { wanted }));
  throw new BotToolRefusal(promptText('whatsapp/tools-grants.chat-not-allowed', { wanted }));
}
