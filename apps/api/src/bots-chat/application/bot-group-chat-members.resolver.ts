import { Inject, Injectable } from '@nestjs/common';
import { type AccessScope, requireTenant } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import type { BotLookupPort } from '../../bots/application/bot-lookup.port';
import { BOT_LOOKUP } from '../../bots/bots.di-tokens';
import { BotErrors } from '../../bots/domain/bots.errors';
import { BOT_GROUP_CHAT_REPOSITORY } from '../bots-chat.di-tokens';
import type { BotGroupChatRepositoryPort } from '../database/bot-group-chat.repository.port';
import type { BotGroupChatEntity } from '../domain/bot-group-chat.entity';

/**
 * Whose a group chat is, and who may be in one: a room is the person's who
 * made it, and its members are bots that person made, since a bot answers
 * only its maker. Anyone else's room is one that does not exist (`BOTS_054`).
 */
@Injectable()
export class BotGroupChatMembersResolver {
  constructor(
    @Inject(BOT_GROUP_CHAT_REPOSITORY) private readonly chats: BotGroupChatRepositoryPort,
    @Inject(BOT_LOOKUP) private readonly lookup: BotLookupPort,
  ) {}

  /** The caller's own room; `BOTS_054` for any other. */
  async ownRoom(scope: AccessScope, groupChatId: string): Promise<BotGroupChatEntity> {
    requireTenant(scope);
    const chat = await this.chats.findOne(scope, groupChatId);
    if (!chat || chat.createdByUserId !== scope.userId) {
      throw new AppError(BotErrors.GROUP_CHAT_NOT_FOUND);
    }
    return chat;
  }

  /** Each a bot of the workspace (`BOTS_001`) the caller made (`BOTS_055`). */
  async assertOwnBots(scope: AccessScope, botIds: readonly string[]): Promise<void> {
    requireTenant(scope);
    const bots = await Promise.all(botIds.map((botId) => this.lookup.bot(scope, botId)));
    for (const bot of bots) {
      if (bot.createdByUserId !== scope.userId) {
        throw new AppError(BotErrors.GROUP_CHAT_MEMBER_INVALID, {
          detail: `${bot.name} is another person's bot`,
          extensions: { botId: bot.id },
        });
      }
    }
  }
}
