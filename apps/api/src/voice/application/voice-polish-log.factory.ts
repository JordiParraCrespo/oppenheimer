import { completionFailureOf } from '@oppenheimer/backend-agents';
import { describeError } from '@oppenheimer/backend-core';

/**
 * The structured record of a clip left as it was heard. A model's refusal is
 * named by its kind, so the transcript, the vocabulary and the provider's
 * words cannot ride along into the log.
 */
export interface NoPolishLog {
  message: 'No polish; using the transcript as heard';
  /** The kind of a model's refusal, else the fault's own message. */
  error: string;
  /** The provider's HTTP status, when it answered one. */
  status?: number;
}

export function noPolishLog(error: unknown): NoPolishLog {
  const refused = completionFailureOf(error);
  return {
    message: 'No polish; using the transcript as heard',
    error: refused?.failure ?? describeError(error),
    ...(refused?.status === undefined ? {} : { status: refused.status }),
  };
}
