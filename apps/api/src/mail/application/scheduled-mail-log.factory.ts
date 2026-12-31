import type { MailSendStatus } from '../domain/mail-send.entity';

/**
 * The structured records the scheduled-send handler hands its logger, one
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
  code: string | undefined;
  error: string;
}): ScheduledMailFailedLog {
  return {
    message: 'A scheduled mail was not sent',
    sendId: fields.sendId,
    code: fields.code,
    error: fields.error,
  };
}

export interface ScheduledMailUnrecordedLog {
  message: 'What became of a scheduled mail was not saved: its row still says sending';
  sendId: string;
  outcome: MailSendStatus;
  error: string;
}

/** `outcome` is what the row should say: `sent` is a mail that went, so nobody sends it again. */
export function scheduledMailUnrecordedLog(fields: {
  sendId: string;
  outcome: MailSendStatus;
  error: string;
}): ScheduledMailUnrecordedLog {
  return {
    message: 'What became of a scheduled mail was not saved: its row still says sending',
    sendId: fields.sendId,
    outcome: fields.outcome,
    error: fields.error,
  };
}
