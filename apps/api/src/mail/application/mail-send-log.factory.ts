import { AppError, loggedError, rootCauseOf } from '@oppenheimer/backend-core';
import type { MailSendStatus } from '../domain/mail-send.entity';

/**
 * The structured records the handlers that send mail hand their loggers, one
 * builder per event. Each takes only the operational fields it names, so the
 * plan's recipients, subject or body, an error's detail or the account's
 * grant cannot ride along into the log.
 */

export interface ScheduledMailOverCapLog {
  message: 'A scheduled mail was not sent: the account is at its daily limit';
  sendId: string;
  sentInWindow: number;
}

export function scheduledMailOverCapLog(fields: {
  sendId: string;
  sentInWindow: number;
}): ScheduledMailOverCapLog {
  return {
    message: 'A scheduled mail was not sent: the account is at its daily limit',
    sendId: fields.sendId,
    sentInWindow: fields.sentInWindow,
  };
}

export interface ScheduledMailFailedLog {
  message: 'A scheduled mail was not sent';
  sendId: string;
  code: string | undefined;
  error: string;
}

/** `error` is an `AppError`'s catalog title, never its detail, or a fault's own message. */
export function scheduledMailFailedLog(fields: {
  sendId: string;
  failure: unknown;
}): ScheduledMailFailedLog {
  return {
    message: 'A scheduled mail was not sent',
    sendId: fields.sendId,
    code: fields.failure instanceof AppError ? fields.failure.code : undefined,
    error: loggedError(fields.failure),
  };
}

export interface ScheduledMailUnclaimedLog {
  message: 'A scheduled mail could not be claimed';
  sendId: string;
  error: string;
}

export function scheduledMailUnclaimedLog(fields: {
  sendId: string;
  failure: unknown;
}): ScheduledMailUnclaimedLog {
  return {
    message: 'A scheduled mail could not be claimed',
    sendId: fields.sendId,
    error: loggedError(fields.failure),
  };
}

export interface MailUnrecordedLog {
  message: 'What became of a mail was not saved: its row still says sending';
  sendId: string;
  outcome: MailSendStatus;
  error: string;
}

/** `outcome` is what the row should say: `sent` is a mail that went, so nobody sends it again. */
export function mailUnrecordedLog(fields: {
  sendId: string;
  outcome: MailSendStatus;
  failure: unknown;
}): MailUnrecordedLog {
  return {
    message: 'What became of a mail was not saved: its row still says sending',
    sendId: fields.sendId,
    outcome: fields.outcome,
    error: loggedError(fields.failure),
  };
}

export interface MailUnconfirmedLog {
  message: 'Gmail did not confirm a mail, which may have gone: its row stays sending';
  sendId: string;
  error: string;
  reason: string | null;
}

/**
 * `error` is what kept Gmail from saying (`failure`'s cause): no answer, or the
 * status it failed with. `reason` is what is at the bottom of it, a deadline or
 * a dropped connection; null when nothing is.
 */
export function mailUnconfirmedLog(fields: {
  sendId: string;
  failure: unknown;
}): MailUnconfirmedLog {
  const { failure } = fields;
  const said = failure instanceof Error ? (failure.cause ?? failure) : failure;
  const reason = rootCauseOf(said);
  return {
    message: 'Gmail did not confirm a mail, which may have gone: its row stays sending',
    sendId: fields.sendId,
    error: loggedError(said),
    reason: reason === null ? null : loggedError(reason),
  };
}
