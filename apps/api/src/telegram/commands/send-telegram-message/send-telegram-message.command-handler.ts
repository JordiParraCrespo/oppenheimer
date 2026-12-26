import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Duration, Time } from '@oppenheimer/backend-core';
import {
  CHANNEL_UNANSWERED_AFTER,
  isChannelUnanswered,
  TELEGRAM_SENDS_PER_DAY,
} from '@oppenheimer/shared';
import type { TelegramDevicePort } from '../../application/telegram-device.port';
import {
  TelegramAccountNotFoundError,
  TelegramChatUnansweredError,
  TelegramNotConnectedError,
  TelegramSendLimitReachedError,
} from '../../application/telegram-errors.factory';
import { telegramSentOrThrow } from '../../application/telegram-send-outcome.policy';
import type { TelegramAccountRepositoryPort } from '../../database/telegram-account.repository.port';
import type { TelegramMessageRepositoryPort } from '../../database/telegram-message.repository.port';
import { telegramSendRefusal } from '../../domain/telegram-send.policy';
import {
  TELEGRAM_ACCOUNT_REPOSITORY,
  TELEGRAM_DEVICE,
  TELEGRAM_MESSAGE_REPOSITORY,
} from '../../telegram.di-tokens';
import { TelegramMessageMapper } from '../../telegram-message.mapper';
import { SendTelegramMessageCommand } from './send-telegram-message.command';

/**
 * Sends a bot's message through one of its owner's Telegram bots: only while
 * the host polls it and under the day's share, through the host's runner, which
 * paces sends to Telegram's own limits. What went is kept beside what the
 * Telegram bot received, marked as the bot's, so the chat reads whole and the
 * day's sends can be counted. Answers Telegram's id for the message.
 * Nor into a chat, but the owner's, that stopped answering (`TELEGRAM_011`).
 */
@CommandHandler(SendTelegramMessageCommand)
export class SendTelegramMessageCommandHandler
  implements ICommandHandler<SendTelegramMessageCommand, string>
{
  constructor(
    @Inject(TELEGRAM_ACCOUNT_REPOSITORY)
    private readonly accounts: TelegramAccountRepositoryPort,
    @Inject(TELEGRAM_MESSAGE_REPOSITORY)
    private readonly messages: TelegramMessageRepositoryPort,
    @Inject(TELEGRAM_DEVICE)
    private readonly device: TelegramDevicePort,
    private readonly mapper: TelegramMessageMapper,
  ) {}

  async execute(command: SendTelegramMessageCommand): Promise<string> {
    const found = await this.accounts.findOwnById(command.scope, command.accountId);
    if (found.isNone()) throw new TelegramAccountNotFoundError();
    const account = found.unwrap();
    const ref = { organizationId: account.organizationId, accountId: account.id };
    const sentToday = await this.messages.countBotSendsSince(
      ref,
      Time.now().subtract(Duration.days(1)).toDate(),
    );
    const refusal = telegramSendRefusal(account.status, sentToday, TELEGRAM_SENDS_PER_DAY);
    if (refusal === 'not_connected') {
      throw new TelegramNotConnectedError({
        detail: `The Telegram bot is ${account.status}.`,
      });
    }
    if (refusal === 'limit_reached') {
      throw new TelegramSendLimitReachedError({
        detail: `Bots sent ${sentToday} messages through it in the last day; ${TELEGRAM_SENDS_PER_DAY} is the most.`,
      });
    }

    const { chatId } = command.chat;
    const last = await this.messages.findInChat(ref, chatId, CHANNEL_UNANSWERED_AFTER, null);
    if (chatId !== account.ownerTelegramId && isChannelUnanswered(last.map((m) => m.fromBot))) {
      throw new TelegramChatUnansweredError({
        detail: `The last ${CHANNEL_UNANSWERED_AFTER} messages there are the bot's own; wait until someone writes.`,
      });
    }

    const sent = telegramSentOrThrow(
      await this.device.send(
        account.hostId,
        command.chat.chatId,
        command.text,
        command.replyToId ?? undefined,
      ),
    );
    await this.messages.recordBotSend(
      this.mapper.fromBotSend({
        account,
        chat: command.chat,
        text: command.text,
        replyToId: command.replyToId,
        sent,
        botId: command.botId,
      }),
    );
    return sent.id;
  }
}
