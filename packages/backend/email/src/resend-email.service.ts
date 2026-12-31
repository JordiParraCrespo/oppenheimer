import { Injectable, Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import { EmailRateLimitedError } from './email.errors';
import { EmailDriver } from './email-driver';
import type { EmailMessage } from './email-message';
import { renderEmail } from './render';
import { resendSendFailedLog, resendSentLog } from './resend-email.log';

/** How long to hold the queue after a per-second refusal that named no wait. */
const DEFAULT_RATE_PAUSE_MS = 1_000;

@Injectable()
export class ResendEmailService extends EmailDriver {
  private readonly logger = new Logger(ResendEmailService.name);
  private readonly resend: Resend;
  private readonly from: string;

  constructor(configService: ConfigService) {
    super();
    this.from = configService.getOrThrow<string>('email.from');
    this.resend = new Resend(configService.get('email.resendApiKey'));
  }

  /**
   * `resend.emails.send()` resolves with `{ data, error }` instead of throwing,
   * so without the throw here a failure (misconfigured sender domain, rate
   * limit, invalid recipient) would reach the caller as a successful send.
   *
   * A refusal for rate or quota is an {@link EmailRateLimitedError} carrying
   * when Resend will take mail again, so the queue waits rather than retries;
   * the worker that holds the queue is what logs it.
   */
  protected async deliver(to: string, message: EmailMessage): Promise<void> {
    const { kind } = message;
    const { data, error, headers } = await this.resend.emails.send({
      from: this.from,
      to,
      subject: message.params.subject,
      html: await renderEmail(message),
    });

    if (error) {
      const resetAt = rateLimitResetOf(error, headers);
      if (resetAt) {
        throw new EmailRateLimitedError(`Resend refused to send: ${error.message}`, resetAt);
      }
      this.logger.error(resendSendFailedLog({ kind, code: error.name, status: error.statusCode }));
      // allow(plain-error): the email queue’s worker sends, and tries again; no client waits for it
      throw new Error(`Resend failed to send email: ${error.message}`);
    }

    this.logger.debug(resendSentLog({ kind, emailId: data?.id }));
  }
}

/**
 * When Resend will take mail again, for a refusal about rate or quota; `null`
 * for any other. Its `retry-after` and `ratelimit-reset` are seconds from now;
 * a spent daily or monthly quota names no wait, so it is the next UTC day or
 * month, when Resend resets it.
 */
export function rateLimitResetOf(
  error: { name: string; statusCode: number | null },
  headers: Record<string, string> | null,
  now: number = Date.now(),
): Date | null {
  const today = new Date(now);
  switch (error.name) {
    case 'daily_quota_exceeded':
      return new Date(
        Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1),
      );
    case 'monthly_quota_exceeded':
      return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1));
    case 'rate_limit_exceeded':
      break;
    default:
      if (error.statusCode !== 429) return null;
  }
  const header = (name: string) =>
    Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name)?.[1];
  for (const name of ['retry-after', 'ratelimit-reset']) {
    const seconds = Number(header(name));
    if (header(name) !== undefined && Number.isFinite(seconds) && seconds >= 0) {
      return new Date(now + Math.max(seconds * 1000, DEFAULT_RATE_PAUSE_MS));
    }
  }
  return new Date(now + DEFAULT_RATE_PAUSE_MS);
}
