import { LlmError } from '@oppenheimer/backend-llm';
import { BotCompletionError } from './bot-engine';

/** Why a model did not answer, in values from closed sets. */
export interface CompletionFailure {
  /** `LlmError.code`, or the kind a bot engine named; `unnamed` when it named none. */
  failure: string;
  /** The provider's HTTP status, when it answered one. */
  status?: number;
}

/**
 * What a caller may log of a completion that failed, whichever model stack
 * raised it; null for a fault that is not a model's. The error's message is
 * left out because it quotes the provider's answer, which can repeat the
 * prompt it was sent.
 */
export function completionFailureOf(error: unknown): CompletionFailure | null {
  if (error instanceof LlmError) {
    return error.status === undefined
      ? { failure: error.code }
      : { failure: error.code, status: error.status };
  }
  if (error instanceof BotCompletionError) return { failure: error.failure ?? 'unnamed' };
  return null;
}
