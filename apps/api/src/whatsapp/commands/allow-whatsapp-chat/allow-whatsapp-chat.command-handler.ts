import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler, QueryBus } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { type BotId, WHATSAPP_CHAT_GRANTS_MAX } from '@oppenheimer/shared';
import { FindBotQuery } from '../../../bots/queries/find-bot/find-bot.query';
import { WhatsappChatResolver } from '../../application/whatsapp-chat.resolver';
import {
  WhatsappChatNotGrantableError,
  WhatsappGrantLimitReachedError,
  WhatsappGrantNotFoundError,
  WhatsappOwnerNotConfirmedError,
} from '../../application/whatsapp-errors.factory';
import type { WhatsappChatGrantRepositoryPort } from '../../database/whatsapp-chat-grant.repository.port';
import { WhatsappChatGrantEntity } from '../../domain/whatsapp-chat-grant.entity';
import { sameWhatsappNumber } from '../../domain/whatsapp-number.policy';
import { WHATSAPP_CHAT_GRANT_REPOSITORY } from '../../whatsapp.di-tokens';
import { AllowWhatsappChatCommand } from './allow-whatsapp-chat.command';

/**
 * Allows a chat on one of the caller's numbers besides their own: a group, or
 * another person (by name, chat id, or a phone number who has not written
 * yet). Only once the owner's own number is confirmed (`WHATSAPP_015`); never
 * the owner's chat, which is always theirs, nor the number's chat with itself
 * (`WHATSAPP_017`). The bot is read as the caller, so another person's bot is
 * not found (`BOTS_001`). Allowing a chat already allowed changes its bot.
 */
@CommandHandler(AllowWhatsappChatCommand)
export class AllowWhatsappChatCommandHandler
  implements ICommandHandler<AllowWhatsappChatCommand, AggregateID>
{
  constructor(
    private readonly chats: WhatsappChatResolver,
    @Inject(WHATSAPP_CHAT_GRANT_REPOSITORY)
    private readonly grants: WhatsappChatGrantRepositoryPort,
    private readonly queryBus: QueryBus,
    private readonly clock: Clock,
  ) {}

  async execute(command: AllowWhatsappChatCommand): Promise<AggregateID> {
    const { scope, botId } = command;
    const account = await this.chats.account(scope, command.accountId);
    if (!account.ownerPhone) throw new WhatsappOwnerNotConfirmedError();
    const target = await this.chats.chat(account, command.chat, { allowNew: true });
    if (
      target.chatKind === 'direct' &&
      (account.isOwner(target.chatId) ||
        (account.phone !== null && sameWhatsappNumber(account.phone, target.chatId)))
    ) {
      throw new WhatsappChatNotGrantableError({
        detail:
          'Your own chat with the number is always yours, and the number cannot talk to itself.',
      });
    }
    if (botId) await this.queryBus.execute(new FindBotQuery({ scope, botId }));
    const of = { organizationId: account.organizationId, accountId: account.id };

    const existing = await this.grants.findByChat(of, target.chatId);
    if (existing.isSome()) return this.update(existing.unwrap(), target.chatName, botId);
    const grant = WhatsappChatGrantEntity.allow({
      ...of,
      chatId: target.chatId,
      chatKind: target.chatKind,
      chatName: target.chatName,
      botId: botId ?? null,
      grantedByBotId: command.grantedByBotId,
    });
    const outcome = await this.grants.insert(grant, WHATSAPP_CHAT_GRANTS_MAX);
    if (outcome === 'inserted') return grant.id;
    if (outcome === 'limit_reached') throw new WhatsappGrantLimitReachedError();
    // Allowed at the same moment by another call: that one stands, with this bot.
    const raced = await this.grants.findByChat(of, target.chatId);
    if (raced.isNone()) throw new WhatsappGrantNotFoundError();
    return this.update(raced.unwrap(), target.chatName, botId);
  }

  private async update(
    grant: WhatsappChatGrantEntity,
    chatName: string | null,
    botId: BotId | null | undefined,
  ): Promise<AggregateID> {
    grant.seenAs(chatName);
    if (botId !== undefined) grant.answerAs(botId, this.clock.now().toDate());
    await this.grants.save(grant, botId === undefined ? ['chatName'] : ['chatName', 'botId']);
    return grant.id;
  }
}
