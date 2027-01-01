import {
  MAIL_MESSAGE_MAX_BYTES,
  MAIL_RECIPIENTS_MAX,
  MAIL_SCHEDULE_MAX_DAYS,
  MAIL_SENDS_PER_DAY,
  type MailPlanAttachment,
  type MailPlanKind,
} from '@oppenheimer/shared';
import { Duration, Time } from '@oppenheimer/shared/time';
import { MailErrors } from './mail.errors';
import type { MailSendStatus } from './mail-send.entity';

/**
 * How much a bot may send, on top of
 * Gmail's own limits: so a loop can never send in bulk from a person's
 * address. Each answers why not, or null.
 */
export function recipientsRefusal(count: number): string | null {
  if (count === 0) return 'A message needs at least one recipient';
  return count > MAIL_RECIPIENTS_MAX
    ? `${count} recipients; a bot sends to at most ${MAIL_RECIPIENTS_MAX} at once`
    : null;
}

/** Sends in the last day from one account, against the daily cap. */
export function dailyRefusal(sentInLastDay: number): string | null {
  return sentInLastDay >= MAIL_SENDS_PER_DAY
    ? `${sentInLastDay} messages sent from this account in the last 24 hours; the limit is ${MAIL_SENDS_PER_DAY}`
    : null;
}

/** The message's files against Gmail's 25 MB; base64 makes each a third larger on the wire. */
export function sizeRefusal(attachmentBytes: number, bodyBytes: number): string | null {
  const total = Math.ceil((attachmentBytes * 4) / 3) + bodyBytes;
  return total > MAIL_MESSAGE_MAX_BYTES
    ? `About ${Math.round(total / 1024 / 1024)} MB with its files; Gmail takes 25 MB at most`
    : null;
}

/**
 * What an approval's earlier attempt means for this one (at most once): one
 * that went is answered as it is, null; one started and never confirmed may
 * have gone, and one that failed (or a scheduled one that was stopped) is
 * asked again rather than retried.
 */
export function priorSendRefusal(status: MailSendStatus): string | null {
  if (status === 'sent') return null;
  return status === 'sending'
    ? 'An earlier attempt at this send started and was never confirmed. Check Sent in Gmail before sending again.'
    : 'An earlier attempt at this send failed. Check Sent in Gmail, then ask again.';
}

/**
 * Whether Gmail's answer to the request that sends leaves open that the
 * message went: no answer came (null: a deadline, a dropped connection), or
 * Gmail failed while it had the message (5xx). Any other refusal is before
 * Gmail takes it.
 */
export function sendAnswerLeavesOpen(status: number | null): boolean {
  return status === null || status >= 500;
}

/**
 * Whether a failed send proves that nothing went out, by its code. Only
 * `MAIL_015` does not: Gmail was asked to send and never said what became of
 * it (`sendAnswerLeavesOpen`). Anything else stopped before that request, or
 * is Gmail refusing it: its quota, a 4xx, a grant that is gone.
 */
export function provesUnsent(code: string | undefined): boolean {
  return code !== MailErrors.SEND_UNCONFIRMED.code;
}

/** The window the daily cap counts over. */
export function dayBefore(now: Date): Date {
  return Time.fromDate(now).subtract(Duration.days(1)).toDate();
}

/** What a bot asks to write: a new message, an answer, or a forward. */
export interface MailRequest {
  kind: Exclude<MailPlanKind, 'draft'>;
  /** The message answered or forwarded. */
  messageId: string | null;
  to: string[];
  cc: string[];
  bcc: string[];
  /** Null keeps the answered message's subject, with `Re:` or `Fwd:`. */
  subject: string | null;
  body: string;
  /** An address the account sends from; null for its default. */
  from: string | null;
  signature: boolean;
  /** Files from messages in the account, beside a forward's own. */
  attachments: { messageId: string; partId: string }[];
  /**
   * Files from outside the account (an image from the bot's chat), already
   * named and measured by whoever holds them; their bytes come with the write.
   */
  localFiles: Extract<MailPlanAttachment, { source: 'chat' }>[];
}

/** The bytes of a plan's files held outside Gmail, by `mailAttachmentKey`. */
export type MailLocalFiles = ReadonlyMap<string, Buffer>;

/** Why a send cannot be scheduled for `at`, or null: it must be in the future, and within the window. */
export function scheduleRefusal(at: Date, now: Date): string | null {
  if (Number.isNaN(at.getTime())) return 'Not a time';
  if (at.getTime() <= now.getTime()) return 'That time has passed';
  const latest = Time.fromDate(now).add(Duration.days(MAIL_SCHEDULE_MAX_DAYS));
  return Time.fromDate(at).isAfter(latest)
    ? `More than ${MAIL_SCHEDULE_MAX_DAYS} days ahead; a bot schedules at most that far`
    : null;
}
