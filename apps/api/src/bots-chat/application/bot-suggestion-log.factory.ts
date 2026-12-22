import { completionFailureOf } from '@oppenheimer/backend-agents';
import { describeError } from '@oppenheimer/backend-core';

/**
 * The structured record of a suggestion the composer did not get. A model's
 * refusal is named by its kind, so the chat it was asked about and the
 * provider's words cannot ride along into the log.
 */
export interface NoSuggestionLog {
  message: 'No suggestion for the composer';
  botId: string;
  /** The kind of a model's refusal, else the fault's own message. */
  reason: string;
}

export function noSuggestionLog(fields: { botId: string; error: unknown }): NoSuggestionLog {
  return {
    message: 'No suggestion for the composer',
    botId: fields.botId,
    reason: completionFailureOf(fields.error)?.failure ?? describeError(fields.error),
  };
}
