import type { TelegramSendOutcome } from './telegram-device.port';

/**
 * The structured records the Telegram bot's sends and intake hand their
 * logger, one builder per event. Each takes only the operational fields it
 * names, so the reply's text, the chat, the sender or a refusal's detail
 * cannot ride along into the log.
 */

/** A send the host did not make: every outcome but `sent`. */
export type TelegramSendNotSent = Exclude<TelegramSendOutcome, { kind: 'sent' }>;

export interface TelegramReplyNotSentLog {
  message: 'A Telegram reply was not sent';
  accountId: string;
  outcome: TelegramSendNotSent['kind'];
  /** The runner's `TG_*`, only when it refused the send. */
  code?: string;
}

export function telegramReplyNotSentLog(fields: {
  accountId: string;
  outcome: TelegramSendNotSent;
}): TelegramReplyNotSentLog {
  return {
    message: 'A Telegram reply was not sent',
    accountId: fields.accountId,
    outcome: fields.outcome.kind,
    ...(fields.outcome.kind === 'failed' ? { code: fields.outcome.code } : {}),
  };
}

export interface TelegramAnsweringFailedLog {
  message: 'Answering Telegram messages failed';
  accountId: string;
}

/** The stack goes beside it, as the logger's second argument. */
export function telegramAnsweringFailedLog(fields: {
  accountId: string;
}): TelegramAnsweringFailedLog {
  return { message: 'Answering Telegram messages failed', accountId: fields.accountId };
}
