import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { Clock, Time } from '@oppenheimer/backend-core';
import { EmailRateLimitedError, EmailService } from '@oppenheimer/backend-email';
import { I18nService, type LocalizedFormatter } from '@oppenheimer/backend-i18n';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import { type Job, type Queue, Worker } from 'bullmq';
import type { LocaleResolverPort } from '../../profile/application/locale-resolver.port';
import { LOCALE_RESOLVER } from '../../profile/profile.di-tokens';
import { EmailJobMapper } from './email-job.mapper';
import type { EmailRecipient } from './email-job.types';
import { EmailJobRefusedError, readEmailJob } from './email-job.util';
import { emailJobRefusedLog, emailQueueHeldLog } from './email-log.util';

/**
 * A ceiling, not a pace: BullMQ honours a manual rate limit
 * ({@link EmailProcessor.holdQueue}) only on a worker that has a `limiter`, so
 * this one is set high enough never to delay ordinary mail. A password reset
 * must not wait behind a burst of sign-ups. The pace a provider wants comes
 * from its own refusal, which holds the queue until its reset.
 */
const SENDS_PER_SECOND = 50;

/**
 * Sends the queued transactional mail.
 *
 * A provider that refuses for rate or quota (`EmailRateLimitedError`) holds the
 * whole queue until it said it will take mail again, and the job goes back to
 * waiting without spending an attempt: retrying each job on its own backoff
 * would spend all five against the same refusal and drop the mail.
 *
 * A job it cannot read (`EmailJobRefusedError`) fails like any other, so it is
 * kept and reported instead of passing for sent. It takes the queue's ordinary
 * retries: during a rollout a newer replica may know the job this one does not.
 */
@Processor(QUEUE_NAMES.EMAIL, { limiter: { max: SENDS_PER_SECOND, duration: 1_000 } })
export class EmailProcessor extends WorkerHost {
  private readonly logger = new Logger(EmailProcessor.name);

  constructor(
    private readonly emailService: EmailService,
    private readonly i18n: I18nService,
    @Inject(LOCALE_RESOLVER)
    private readonly locales: LocaleResolverPort,
    private readonly mapper: EmailJobMapper,
    @InjectQueue(QUEUE_NAMES.EMAIL)
    private readonly queue: Queue,
    private readonly clock: Clock,
  ) {
    super();
  }

  async process(job: Job): Promise<void> {
    this.logger.log({ message: 'Processing an email job', jobId: job.id, jobName: job.name });
    try {
      await this.send(job);
    } catch (error) {
      if (error instanceof EmailRateLimitedError) await this.holdQueue(job, error.resetAt);
      if (error instanceof EmailJobRefusedError) this.logIfFinal(job, error);
      throw error;
    }
  }

  /**
   * Hold every job on the queue until `resetAt`, and put this one back to wait
   * for it. `Worker.RateLimitError` is how BullMQ is told the job did not fail.
   */
  private async holdQueue(job: Job, resetAt: Date): Promise<never> {
    const ms = Math.max(1_000, Time.fromDate(resetAt).since(this.clock.now()).toMilliseconds());
    this.logger.warn(emailQueueHeldLog({ jobId: job.id, jobName: job.name, holdMs: ms, resetAt }));
    await this.queue.rateLimit(ms);
    throw Worker.RateLimitError();
  }

  /** Says once, when the retries are spent, that this job will never be an email. */
  private logIfFinal(job: Job, refusal: EmailJobRefusedError): void {
    if (job.attemptsMade + 1 < (job.opts.attempts ?? 1)) return;
    this.logger.error(
      emailJobRefusedLog({ jobId: job.id, jobName: job.name, reason: refusal.reason }),
    );
  }

  private async send(job: Job): Promise<void> {
    const email = readEmailJob(job.name, job.data);
    const t = await this.formatter(email.recipient);
    await email.send({ emails: this.emailService, mapper: this.mapper }, t);
  }

  /**
   * The language to write in. A job that names the recipient's user id reads
   * their saved preference; one that only has an address (an invitation) is
   * matched to an account by that address, and a stranger gets the default.
   */
  private async formatter(recipient: EmailRecipient): Promise<LocalizedFormatter> {
    const resolved = recipient.userId
      ? await this.locales.resolveForRecipient(recipient.userId)
      : await this.locales.resolveForEmailRecipient(recipient.to);
    return this.i18n.for(resolved.locale, resolved.timeZone);
  }
}
