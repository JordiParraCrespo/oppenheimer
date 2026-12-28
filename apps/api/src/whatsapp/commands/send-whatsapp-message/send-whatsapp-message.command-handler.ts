import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Duration, Time } from '@oppenheimer/backend-core';
import { WHATSAPP_SENDS_PER_DAY } from '@oppenheimer/shared';
import type {
  WhatsappDevicePort,
  WhatsappSendOutcome,
} from '../../application/whatsapp-device.port';
import {
  WhatsappAccountNotFoundError,
  WhatsappHostUnsupportedError,
  WhatsappNotConnectedError,
  WhatsappSendLimitReachedError,
} from '../../application/whatsapp-errors.factory';
import { WhatsappSendGuardResolver } from '../../application/whatsapp-send-guard.resolver';
import { whatsappSentOrThrow } from '../../application/whatsapp-send-outcome.policy';
import type { WhatsappAccountRepositoryPort } from '../../database/whatsapp-account.repository.port';
import type { WhatsappMessageRepositoryPort } from '../../database/whatsapp-message.repository.port';
import {
  WHATSAPP_ACCOUNT_REPOSITORY,
  WHATSAPP_DEVICE,
  WHATSAPP_MESSAGE_REPOSITORY,
} from '../../whatsapp.di-tokens';
import { WhatsappMessageMapper } from '../../whatsapp-message.mapper';
import { SendWhatsappMessageCommand } from './send-whatsapp-message.command';

/**
 * Sends a bot's message from one of its owner's numbers: only while the device
 * is connected and under the day's share, which a send claims before it goes so
 * that sends at once cannot pass it together. The host's runner keeps a budget
 * of its own. What went is kept beside what the number received,
 * marked as the bot's, so the chat reads whole and the day's sends can be
 * counted; a voice note is kept as one, with the text it spoke as its
 * transcript and never its audio. Answers WhatsApp's id for the message.
 *
 * Nothing goes where a bot may not write first (`WhatsappSendGuardResolver`):
 * a person who said stop, a chat that stopped answering, a held owner.
 */
@CommandHandler(SendWhatsappMessageCommand)
export class SendWhatsappMessageCommandHandler
  implements ICommandHandler<SendWhatsappMessageCommand, string>
{
  constructor(
    @Inject(WHATSAPP_ACCOUNT_REPOSITORY)
    private readonly accounts: WhatsappAccountRepositoryPort,
    @Inject(WHATSAPP_MESSAGE_REPOSITORY)
    private readonly messages: WhatsappMessageRepositoryPort,
    @Inject(WHATSAPP_DEVICE)
    private readonly device: WhatsappDevicePort,
    private readonly mapper: WhatsappMessageMapper,
    private readonly guard: WhatsappSendGuardResolver,
  ) {}

  async execute(command: SendWhatsappMessageCommand): Promise<string> {
    const found = await this.accounts.findOwnById(command.scope, command.accountId);
    if (found.isNone()) throw new WhatsappAccountNotFoundError();
    const account = found.unwrap();
    const ref = { organizationId: account.organizationId, accountId: account.id };
    if (account.status !== 'connected') {
      throw new WhatsappNotConnectedError({ detail: `The number is ${account.status}.` });
    }
    await this.guard.assertMayWrite(account, command.chat.chatId);

    const claim = await this.messages.claimBotSend(
      ref,
      Time.now().subtract(Duration.days(1)).toDate(),
      WHATSAPP_SENDS_PER_DAY,
    );
    if (claim.outcome === 'over_cap') {
      throw new WhatsappSendLimitReachedError({
        detail: `Bots sent ${claim.sentInWindow} messages from it in the last day; ${WHATSAPP_SENDS_PER_DAY} is the most.`,
      });
    }

    const outcome = await this.deliver(account.hostId, command);
    // A send nobody answered for may have gone, so it keeps its place in the day.
    if (outcome.kind !== 'sent' && outcome.kind !== 'timed_out') {
      await this.messages.releaseBotSend(ref, claim.claimId);
    }
    if (outcome.kind === 'not_supported' && command.voice) {
      throw new WhatsappHostUnsupportedError({
        detail: 'The host’s runner predates sending voice notes; updating it fixes this.',
      });
    }
    const sent = whatsappSentOrThrow(outcome);
    await this.messages.recordBotSend(
      this.mapper.fromBotSend({
        account,
        chat: command.chat,
        text: command.text,
        sent,
        botId: command.botId,
        voiceSeconds: command.voice?.seconds,
      }),
      claim.claimId,
    );
    return sent.id;
  }

  /**
   * The message on the host: a text, or a voice note, and what came of it.
   * Audio too large for one link frame is the link adapter's to refuse
   * (`WA_006`), before it could close the link.
   */
  private deliver(
    hostId: string,
    { chat, text, voice }: SendWhatsappMessageCommand,
  ): Promise<WhatsappSendOutcome> {
    return voice
      ? this.device.sendVoice(hostId, chat.chatId, voice.audio, voice.seconds)
      : this.device.send(hostId, chat.chatId, text);
  }
}
