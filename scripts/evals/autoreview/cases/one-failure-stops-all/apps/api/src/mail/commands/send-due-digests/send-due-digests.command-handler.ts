import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError, loggedError } from '@oppenheimer/backend-core';
import { MailDigestComposeResolver } from '../../application/mail-digest-compose.resolver';
import type { MailDigestRepositoryPort } from '../../database/mail-digest.repository.port';
import type { MailDigestEntity } from '../../domain/mail-digest.entity';
import { provesUnsent } from '../../domain/mail-send.policy';
import { MAIL_DIGEST_REPOSITORY } from '../../mail.di-tokens';
import { SendDueDigestsCommand } from './send-due-digests.command';

/** How many a tick takes; the rest are due on the next one, a minute later. */
const DUE_PER_TICK = 50;

/**
 * Sends the mail digests that are due, oldest first, once a minute for every
 * workspace. Each is claimed before Gmail is asked, which takes it out of the due
 * ones, so another replica cannot send it twice. A claimed one that fails ends as
 * failed when nothing went out, else as unconfirmed, and is not tried again. An
 * account's row goes when the person disconnects Gmail; its digests stay.
 */
@CommandHandler(SendDueDigestsCommand)
export class SendDueDigestsCommandHandler
  implements ICommandHandler<SendDueDigestsCommand, number>
{
  private readonly logger = new Logger(SendDueDigestsCommandHandler.name);

  constructor(
    @Inject(MAIL_DIGEST_REPOSITORY)
    private readonly digests: MailDigestRepositoryPort,
    private readonly compose: MailDigestComposeResolver,
  ) {}

  async execute({ now }: SendDueDigestsCommand): Promise<number> {
    const due = await this.digests.findDue(now, DUE_PER_TICK);
    let sent = 0;
    for (const digest of due) sent += await this.sendOne(digest, now);
    return sent;
  }

  /** One due digest: claimed, then sent. 1 when it went. */
  private async sendOne(digest: MailDigestEntity, now: Date): Promise<number> {
    const account = await this.digests.getAccount(digest.accountId);
    if (!(await this.digests.claim(digest, now))) return 0;
    try {
      await this.compose.send(digest, account);
      return 1;
    } catch (error) {
      this.logger.warn({
        message: 'A mail digest was not sent, or not confirmed',
        digestId: digest.id,
        error: loggedError(error),
      });
      await this.settle(digest, error);
      return 0;
    }
  }

  /** What a failed send came to. One that cannot be saved stays claimed, and stops no other. */
  private async settle(digest: MailDigestEntity, failure: unknown): Promise<void> {
    const code = failure instanceof AppError ? failure.code : undefined;
    try {
      await this.digests.settle(digest.id, provesUnsent(code) ? 'failed' : 'unconfirmed');
    } catch (error) {
      this.logger.error({
        message: 'How a mail digest ended could not be saved',
        digestId: digest.id,
        error: loggedError(error),
      });
    }
  }
}
