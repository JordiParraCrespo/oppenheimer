import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { TelegramReplyResolver } from '../../application/telegram-reply.resolver';
import type { TelegramAccountRepositoryPort } from '../../database/telegram-account.repository.port';
import { TELEGRAM_ACCOUNT_REPOSITORY } from '../../telegram.di-tokens';
import { NotifyTelegramOwnerCommand } from './notify-telegram-owner.command';

/**
 * Sends a bot's urgent notice to the owner's direct chat with the Telegram bot
 * this bot answers on, while it is connected and its owner recorded. Answers
 * how many messages went: none when no such Telegram bot is the owner's.
 */
@CommandHandler(NotifyTelegramOwnerCommand)
export class NotifyTelegramOwnerCommandHandler
  implements ICommandHandler<NotifyTelegramOwnerCommand, number>
{
  constructor(
    @Inject(TELEGRAM_ACCOUNT_REPOSITORY)
    private readonly accounts: TelegramAccountRepositoryPort,
    private readonly replies: TelegramReplyResolver,
  ) {}

  async execute(command: NotifyTelegramOwnerCommand): Promise<number> {
    const accounts = await this.accounts.findAllOwn(command.scope);
    const account = accounts.find(
      (each) => each.isConnected && each.answeringBotId === command.botId && each.ownerTelegramId,
    );
    if (!account?.ownerTelegramId) return 0;
    return this.replies.send(
      account,
      { chatId: account.ownerTelegramId, chatName: null, replyToId: null },
      command.text,
      command.botId,
    );
  }
}
