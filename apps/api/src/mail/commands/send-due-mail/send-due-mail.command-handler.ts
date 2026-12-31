import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError, Clock, loggedError } from '@oppenheimer/backend-core';
import { MAIL_SENDS_PER_DAY } from '@oppenheimer/shared';
import { GmailCallResolver } from '../../application/gmail-call.resolver';
import { MailComposeResolver } from '../../application/mail-compose.resolver';
import { MailGmailNotConnectedError } from '../../application/mail-errors.factory';
import {
  mailUnconfirmedLog,
  mailUnrecordedLog,
  scheduledMailFailedLog,
  scheduledMailOverCapLog,
} from '../../application/mail-send-log.factory';
import type { MailSendRepositoryPort } from '../../database/mail-send.repository.port';
import type { MailSendEntity } from '../../domain/mail-send.entity';
import { dayBefore, provesUnsent } from '../../domain/mail-send.policy';
import type { GmailSentRef } from '../../infrastructure/gmail-provider.port';
import { MAIL_SEND_REPOSITORY } from '../../mail.di-tokens';
import { SendDueMailCommand } from './send-due-mail.command';

/** How many due sends are read at once. */
const DUE_PER_BATCH = 50;
/** How long a tick keeps taking batches; what is left goes on the next one. */
const TICK_BUDGET_MS = 45_000;

/**
 * Sends the scheduled mail that is due, each as the plan it was approved with.
 * Each is claimed with a conditional write before Gmail is asked, so a cancel,
 * another replica or the next tick cannot send it twice, and none is retried
 * on its own. One is recorded as failed only when nothing went out
 * (`provesUnsent`). One Gmail never confirmed, and one whose outcome cannot be
 * saved, stay `sending`: they may have gone, so nobody is told to send them
 * again. The claim takes the account's daily cap under the lock an immediate
 * send takes; past it, it is recorded as failed. One failing stops no other.
 */
@CommandHandler(SendDueMailCommand)
export class SendDueMailCommandHandler implements ICommandHandler<SendDueMailCommand, number> {
  private readonly logger = new Logger(SendDueMailCommandHandler.name);

  constructor(
    private readonly gmail: GmailCallResolver,
    private readonly compose: MailComposeResolver,
    @Inject(MAIL_SEND_REPOSITORY) private readonly sends: MailSendRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute({ now }: SendDueMailCommand): Promise<number> {
    // A length of time, so the monotonic clock: a wall clock set back would stretch the tick.
    const started = performance.now();
    let sent = 0;
    let due: MailSendEntity[];
    // Batch after batch while the tick has time: a busy minute still goes within it.
    do {
      due = await this.sends.findDue(now, DUE_PER_BATCH);
      for (const send of due) sent += await this.sendOne(send, now);
    } while (due.length === DUE_PER_BATCH && performance.now() - started <= TICK_BUDGET_MS);
    return sent;
  }

  /** One due send: claimed under the account's daily cap, then sent as its plan. */
  private async sendOne(send: MailSendEntity, now: Date): Promise<number> {
    const claim = await this.sends.claimDueUnderCap(send, dayBefore(now), MAIL_SENDS_PER_DAY);
    if (claim.outcome === 'taken') return 0;
    if (claim.outcome === 'over_cap') {
      this.logger.warn(
        scheduledMailOverCapLog({ sendId: send.id, sentInWindow: claim.sentInWindow }),
      );
      return 0;
    }
    try {
      const sent = await this.deliver(send);
      send.sent(sent.messageId, sent.threadId, this.clock.now().toDate());
    } catch (error) {
      this.settle(send, error);
    }
    await this.record(send);
    return send.status === 'sent' ? 1 : 0;
  }

  /** What a send that threw came to: failed when nothing went out, else never confirmed. */
  private settle(send: MailSendEntity, error: unknown): void {
    const code = error instanceof AppError ? error.code : undefined;
    const at = this.clock.now().toDate();
    if (!provesUnsent(code)) {
      send.unconfirmed(at);
      this.logger.warn(mailUnconfirmedLog({ sendId: send.id, failure: error }));
      return;
    }
    send.failed(at);
    this.logger.warn(scheduledMailFailedLog({ sendId: send.id, code, error: loggedError(error) }));
  }

  /** One that cannot be saved stops neither the rest nor the tick. Its row keeps the
   * message too: the write that would drop it is the one that failed. */
  private async record(send: MailSendEntity): Promise<void> {
    try {
      await this.sends.saveOutcome(send);
    } catch (error) {
      this.logger.error(
        mailUnrecordedLog({ sendId: send.id, outcome: send.status, failure: error }),
      );
    }
  }

  private async deliver(send: MailSendEntity): Promise<GmailSentRef> {
    const plan = send.plan;
    if (!plan || !send.connectionId) {
      throw new MailGmailNotConnectedError({
        detail: 'The account it was to go from is gone',
      });
    }
    const scope = emptyScope(send.userId, send.organizationId);
    const connection = await this.gmail.activeConnection(scope, send.connectionId);
    return this.gmail.call(connection, (provider, grant) =>
      this.compose.deliver(provider, grant, plan, new Map()),
    );
  }
}
