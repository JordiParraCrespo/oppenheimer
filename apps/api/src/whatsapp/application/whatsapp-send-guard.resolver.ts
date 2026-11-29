import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '@oppenheimer/backend-core';
import { CHANNEL_UNANSWERED_AFTER } from '@oppenheimer/shared';
import type { WhatsappChatGrantRepositoryPort } from '../database/whatsapp-chat-grant.repository.port';
import type { WhatsappMessageRepositoryPort } from '../database/whatsapp-message.repository.port';
import { WhatsappErrors } from '../domain/whatsapp.errors';
import type { WhatsappAccountEntity } from '../domain/whatsapp-account.entity';
import { WHATSAPP_CHAT_GRANT_REPOSITORY, WHATSAPP_MESSAGE_REPOSITORY } from '../whatsapp.di-tokens';

/**
 * Whether a bot may write first into a chat, past the day's share: never to
 * the owner's own chat while their number is held (`WHATSAPP_021`);
 * outside it, never to a person who asked the number to stop
 * (`WHATSAPP_020`), nor into a chat whose last
 * `CHANNEL_UNANSWERED_AFTER` messages are the number's own (`WHATSAPP_019`,
 * §7.2). Throws the refusal the bot reads.
 */
@Injectable()
export class WhatsappSendGuardResolver {
  constructor(
    @Inject(WHATSAPP_MESSAGE_REPOSITORY)
    private readonly messages: WhatsappMessageRepositoryPort,
    @Inject(WHATSAPP_CHAT_GRANT_REPOSITORY)
    private readonly grants: WhatsappChatGrantRepositoryPort,
  ) {}

  async assertMayWrite(account: WhatsappAccountEntity, chatId: string): Promise<void> {
    if (account.isOwner(chatId)) {
      if (!account.isOwnerHeld) return;
      throw new AppError(WhatsappErrors.OWNER_MOVED, {
        detail: 'Nothing goes to it until the owner confirms in Settings → WhatsApp.',
      });
    }
    const ref = { organizationId: account.organizationId, accountId: account.id };
    const grant = await this.grants.findByChat(ref, chatId);
    if (grant.isSome() && grant.unwrap().isStopped) {
      throw new AppError(WhatsappErrors.CHAT_STOPPED, {
        detail: 'They asked not to be written to; wait until they write again.',
      });
    }
    const unanswered = await this.messages.findUnanswered(ref, [chatId], CHANNEL_UNANSWERED_AFTER);
    if (unanswered.has(chatId)) {
      throw new AppError(WhatsappErrors.CHAT_UNANSWERED, {
        detail: `The last ${CHANNEL_UNANSWERED_AFTER} messages there are the number's own, with no answer; wait until someone writes.`,
      });
    }
  }
}
