import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, Duration, loggedStack } from '@oppenheimer/backend-core';
import { TELEGRAM_MESSAGES_KEPT_MAX, TELEGRAM_RETENTION_DAYS } from '@oppenheimer/shared';
import { TelegramAnswerResolver } from '../../application/telegram-answer.resolver';
import { telegramAnsweringFailedLog } from '../../application/telegram-delivery-log.factory';
import type { TelegramAccountRepositoryPort } from '../../database/telegram-account.repository.port';
import type { TelegramMessageRepositoryPort } from '../../database/telegram-message.repository.port';
import { TelegramOwnerWroteDomainEvent } from '../../domain/events/telegram-owner-wrote.domain-event';
import type { TelegramAccountEntity } from '../../domain/telegram-account.entity';
import type { TelegramInboundAction } from '../../domain/telegram-inbound.policy';
import type { TelegramMessageDraft } from '../../domain/telegram-message.types';
import { receivedDraftOf } from '../../domain/telegram-message-draft.factory';
import { TELEGRAM_ACCOUNT_REPOSITORY, TELEGRAM_MESSAGE_REPOSITORY } from '../../telegram.di-tokens';
import { ReceiveTelegramMessagesCommand } from './receive-telegram-messages.command';

/** Old messages one intake deletes at most, so a batch never waits on a long purge. */
export const TELEGRAM_PRUNE_BATCH = 500;

/**
 * Keeps what a host's Telegram bot received, and answers the outbox keys the
 * host may forget: every message stored, or already stored (a resend after a
 * dropped link), and every message for a host with no connected bot, which
 * nobody will read. Intake also deletes a batch of the bot's messages past
 * `TELEGRAM_RETENTION_DAYS`, and of its oldest past `TELEGRAM_MESSAGES_KEPT_MAX`,
 * which is the table's whole retention.
 *
 * Each new message in a direct chat is also acted on
 * (`telegramInboundAction`): the owner's message wakes the bot that answers
 * here, through `TelegramOwnerWroteDomainEvent` staged with the message; a
 * `start` link's code records the owner; a stranger gets one fixed line a
 * day. The lines go after the messages are stored and are not waited on, so
 * a slow host never holds up intake; a resent message acts on nothing again.
 */
@CommandHandler(ReceiveTelegramMessagesCommand)
export class ReceiveTelegramMessagesCommandHandler
  implements ICommandHandler<ReceiveTelegramMessagesCommand, string[]>
{
  private readonly logger = new Logger(ReceiveTelegramMessagesCommandHandler.name);

  constructor(
    @Inject(TELEGRAM_ACCOUNT_REPOSITORY)
    private readonly accounts: TelegramAccountRepositoryPort,
    @Inject(TELEGRAM_MESSAGE_REPOSITORY)
    private readonly messages: TelegramMessageRepositoryPort,
    private readonly answers: TelegramAnswerResolver,
    private readonly clock: Clock,
  ) {}

  async execute({ hostId, messages }: ReceiveTelegramMessagesCommand): Promise<string[]> {
    const keys = messages.map((message) => message.key);
    const found = await this.accounts.findByHostForSystem(hostId);
    if (found.isNone()) return keys;
    const account = found.unwrap();
    const now = this.clock.now();
    const drafts = messages.map((message) => receivedDraftOf(account, message));
    const actions = await this.answers.decide(account, drafts, now.toDate());
    const actionOf = (draft: TelegramMessageDraft): TelegramInboundAction =>
      actions.get(`${draft.chatId}/${draft.externalId}`) ?? { kind: 'ignore' };
    const quoted = await this.answers.quoted(account, drafts, actionOf);
    const inserted = await this.messages.insertMany(drafts, {
      ownerTelegramId: account.ownerTelegramId,
      eventFor: (draft) => this.owed(account, draft, actionOf(draft), quoted.get(draft) ?? null),
    });
    const ref = { organizationId: account.organizationId, accountId: account.id };
    await this.messages.pruneBefore(
      ref,
      now.subtract(Duration.days(TELEGRAM_RETENTION_DAYS)).toDate(),
      TELEGRAM_PRUNE_BATCH,
    );
    await this.messages.pruneBeyond(ref, TELEGRAM_MESSAGES_KEPT_MAX, TELEGRAM_PRUNE_BATCH);
    if (inserted.length > 0) {
      void this.answers
        .answer(account, inserted, actionOf, now.toDate())
        .catch((error: unknown) =>
          this.logger.error(
            telegramAnsweringFailedLog({ accountId: account.id }),
            loggedStack(error),
          ),
        );
    }
    return keys;
  }

  /**
   * The event a new message owes, given the id of the owner's last `/new` at
   * or before it: the owner wrote to the bot that answers here.
   */
  private owed(
    account: TelegramAccountEntity,
    draft: TelegramMessageDraft,
    action: TelegramInboundAction,
    repliesTo: string | null,
  ): ((lastNewId: string) => TelegramOwnerWroteDomainEvent) | null {
    const answeringBotId = account.answeringBotId;
    if (action.kind !== 'owner' || !answeringBotId) return null;
    return (lastNewId) =>
      new TelegramOwnerWroteDomainEvent({
        aggregateId: account.id,
        reason: `the owner of Telegram bot ${account.id} wrote to it (${action.command}) and bot ${answeringBotId} answers there`,
        organizationId: account.organizationId,
        userId: account.userId,
        answeringBotId,
        chatId: draft.chatId,
        messageId: draft.externalId,
        conversationStartsAt: lastNewId,
        command: action.command,
        text: action.text,
        repliesTo,
      });
  }
}
