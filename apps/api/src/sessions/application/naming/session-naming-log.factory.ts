import { completionFailureOf } from '@oppenheimer/backend-agents';
import { loggedError } from '@oppenheimer/backend-core';
import type { SessionId } from '@oppenheimer/shared';

/**
 * The structured record of a title a session did not get. It names the
 * session by its id and a model's refusal by its kind: the prompt, the
 * conversation, the title and the provider's words cannot ride along.
 */
export type SessionNamingFault =
  | 'No model title; naming the session from its prompt'
  | 'No conversation title for a session'
  | 'Naming a session failed'
  | 'Renaming a session failed';

export interface SessionNamingLog {
  message: SessionNamingFault;
  sessionId: SessionId;
  /** The kind of a model's refusal, else the fault's own message. */
  error: string;
  /** The provider's HTTP status, when it answered one. */
  status?: number;
}

export function sessionNamingLog(
  message: SessionNamingFault,
  sessionId: SessionId,
  error: unknown,
): SessionNamingLog {
  const refused = completionFailureOf(error);
  return {
    message,
    sessionId,
    error: refused?.failure ?? loggedError(error),
    ...(refused?.status === undefined ? {} : { status: refused.status }),
  };
}
