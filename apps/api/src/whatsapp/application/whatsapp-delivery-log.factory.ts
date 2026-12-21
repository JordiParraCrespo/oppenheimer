import type { WhatsappSendOutcome } from './whatsapp-device.port';

/**
 * The structured records the WhatsApp number's sends and intake hand their
 * logger, one builder per event. Each takes only the operational fields it
 * names, so the reply's text or audio, the chat, the sender or a refusal's
 * detail cannot ride along into the log.
 */

/** A send the host did not make: every outcome but `sent`. */
export type WhatsappSendNotSent = Exclude<WhatsappSendOutcome, { kind: 'sent' }>;

interface NotSentFields {
  accountId: string;
  outcome: WhatsappSendNotSent['kind'];
  /** The runner's `WHATSAPP_*`, only when it refused the send. */
  code?: string;
}

export interface WhatsappReplyNotSentLog extends NotSentFields {
  message: 'A WhatsApp reply was not sent';
}

export interface WhatsappVoiceReplyNotSentLog extends NotSentFields {
  message: 'A WhatsApp voice reply was not sent';
}

function notSentFields(fields: { accountId: string; outcome: WhatsappSendNotSent }): NotSentFields {
  return {
    accountId: fields.accountId,
    outcome: fields.outcome.kind,
    ...(fields.outcome.kind === 'failed' ? { code: fields.outcome.code } : {}),
  };
}

export function whatsappReplyNotSentLog(fields: {
  accountId: string;
  outcome: WhatsappSendNotSent;
}): WhatsappReplyNotSentLog {
  return { message: 'A WhatsApp reply was not sent', ...notSentFields(fields) };
}

export function whatsappVoiceReplyNotSentLog(fields: {
  accountId: string;
  outcome: WhatsappSendNotSent;
}): WhatsappVoiceReplyNotSentLog {
  return { message: 'A WhatsApp voice reply was not sent', ...notSentFields(fields) };
}

export interface WhatsappReactionNotSentLog extends NotSentFields {
  message: 'A WhatsApp reaction was not sent';
}

export function whatsappReactionNotSentLog(fields: {
  accountId: string;
  outcome: WhatsappSendNotSent;
}): WhatsappReactionNotSentLog {
  return { message: 'A WhatsApp reaction was not sent', ...notSentFields(fields) };
}

export interface WhatsappAnsweringFailedLog {
  message: 'Answering WhatsApp messages failed';
  accountId: string;
}

/** The stack goes beside it, as the logger's second argument. */
export function whatsappAnsweringFailedLog(fields: {
  accountId: string;
}): WhatsappAnsweringFailedLog {
  return { message: 'Answering WhatsApp messages failed', accountId: fields.accountId };
}
