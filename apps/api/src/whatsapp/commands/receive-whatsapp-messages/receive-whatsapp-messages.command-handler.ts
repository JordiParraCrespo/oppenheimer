import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, Duration, loggedStack } from '@oppenheimer/backend-core';
import { WHATSAPP_MESSAGES_KEPT_MAX, WHATSAPP_RETENTION_DAYS } from '@oppenheimer/shared';
import { WhatsappAnswerResolver } from '../../application/whatsapp-answer.resolver';
import { whatsappAnsweringFailedLog } from '../../application/whatsapp-delivery-log.factory';
import type { WhatsappAccountRepositoryPort } from '../../database/whatsapp-account.repository.port';
import type { WhatsappMessageRepositoryPort } from '../../database/whatsapp-message.repository.port';
import { receivedDraftOf } from '../../domain/whatsapp-message-draft.factory';
import { WHATSAPP_ACCOUNT_REPOSITORY, WHATSAPP_MESSAGE_REPOSITORY } from '../../whatsapp.di-tokens';
import { ReceiveWhatsappMessagesCommand } from './receive-whatsapp-messages.command';

/** Old messages one intake deletes at most, so a batch never waits on a long purge. */
export const WHATSAPP_PRUNE_BATCH = 500;

/**
 * Keeps what a host's number saw, and answers the outbox keys the host may
 * forget: every message stored, or already stored (a resend after a dropped
 * link), and every message for a host with no linked number, which nobody
 * will read. Intake also deletes a batch of the number's messages past
 * `WHATSAPP_RETENTION_DAYS`, and of its oldest past `WHATSAPP_MESSAGES_KEPT_MAX`,
 * which is the table's whole retention.
 *
 * The confirmed owner's messages in their own chat are also acted on
 * (`WhatsappAnswerResolver`): a "Name: …" is matched against their bots
 * before the batch is stored, each is placed in its chat once it is in, and
 * one that asks the chat's bot something stages `WhatsappOwnerWroteDomainEvent`
 * with it. A person's "stop" in a chat it allows is kept on the chat and
 * answered with one line. Fixed lines go after the messages are stored and are not waited
 * on, so a slow host never holds up intake; a resent message acts on nothing
 * again.
 */
@CommandHandler(ReceiveWhatsappMessagesCommand)
export class ReceiveWhatsappMessagesCommandHandler
  implements ICommandHandler<ReceiveWhatsappMessagesCommand, string[]>
{
  private readonly logger = new Logger(ReceiveWhatsappMessagesCommandHandler.name);

  constructor(
    @Inject(WHATSAPP_ACCOUNT_REPOSITORY)
    private readonly accounts: WhatsappAccountRepositoryPort,
    @Inject(WHATSAPP_MESSAGE_REPOSITORY)
    private readonly messages: WhatsappMessageRepositoryPort,
    private readonly answers: WhatsappAnswerResolver,
    private readonly clock: Clock,
  ) {}

  async execute({ hostId, messages }: ReceiveWhatsappMessagesCommand): Promise<string[]> {
    const keys = messages.map((message) => message.key);
    const found = await this.accounts.findByHostForSystem(hostId);
    if (found.isNone()) return keys;
    const account = found.unwrap();
    const now = this.clock.now();
    const batch = await this.answers.decide(
      account,
      messages.map((message) => receivedDraftOf(account, message)),
      now.toDate(),
    );
    const stored = await this.messages.insertMany(batch.drafts, this.answers.owed(account, batch));
    const ref = { organizationId: account.organizationId, accountId: account.id };
    await this.messages.pruneBefore(
      ref,
      now.subtract(Duration.days(WHATSAPP_RETENTION_DAYS)).toDate(),
      WHATSAPP_PRUNE_BATCH,
    );
    await this.messages.pruneBeyond(ref, WHATSAPP_MESSAGES_KEPT_MAX, WHATSAPP_PRUNE_BATCH);
    const lined = new Set(['stop', 'held']);
    if (stored.some((message) => message.place || lined.has(batch.actionOf(message).kind))) {
      void this.answers
        .answer(account, stored, batch, now.toDate())
        .catch((error: unknown) =>
          this.logger.error(
            whatsappAnsweringFailedLog({ accountId: account.id }),
            loggedStack(error),
          ),
        );
    }
    return keys;
  }
}
