import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { WhatsappAnsweringBotResolver } from '../../application/whatsapp-answering-bot.resolver';
import { WhatsappReplyResolver } from '../../application/whatsapp-reply.resolver';
import type { WhatsappAccountRepositoryPort } from '../../database/whatsapp-account.repository.port';
import { WHATSAPP_ACCOUNT_REPOSITORY } from '../../whatsapp.di-tokens';
import { NotifyWhatsappOwnerCommand } from './notify-whatsapp-owner.command';

/**
 * Sends a bot's urgent notice to the owner's own chat on the first of their
 * numbers where this bot answers that chat (`WhatsappAnsweringBotResolver`):
 * connected, the owner confirmed, and this bot the chat's bot now. Answers
 * how many messages went: none when it answers the owner on no number.
 */
@CommandHandler(NotifyWhatsappOwnerCommand)
export class NotifyWhatsappOwnerCommandHandler
  implements ICommandHandler<NotifyWhatsappOwnerCommand, number>
{
  constructor(
    @Inject(WHATSAPP_ACCOUNT_REPOSITORY)
    private readonly accounts: WhatsappAccountRepositoryPort,
    private readonly answering: WhatsappAnsweringBotResolver,
    private readonly replies: WhatsappReplyResolver,
  ) {}

  async execute(command: NotifyWhatsappOwnerCommand): Promise<number> {
    for (const account of await this.accounts.findAllOwn(command.scope)) {
      const chatId = account.ownerPhone;
      if (!chatId) continue;
      const answered = await this.answering.answering({
        organizationId: account.organizationId,
        accountId: account.id,
        chatId,
        botId: command.botId,
      });
      if (!answered) continue;
      return this.replies.send(
        answered.account,
        { chatId, quote: null },
        command.text,
        command.botId,
      );
    }
    return 0;
  }
}
