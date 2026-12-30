/**
 * The structured records auth's stores, queue and hooks hand their logger.
 * Each takes only the fields it names: a credential, a session token, an
 * account's address or a cache key cannot ride along into the log. `error` is
 * the fault's own message.
 */

/** What can fail around a delegated session; each is answered by minting again or by the entry's expiry. */
export type DelegatedSessionFault =
  | 'Delegated session cache read failed'
  | 'Delegated session cache write failed'
  | 'Could not mint a delegated session'
  | 'Superseded delegated sessions were not retired'
  | 'Delegated session eviction failed'
  | 'Delegated session generation bump failed';

/** What can fail in the Redis copy of the sessions; Postgres still answers. */
export type SessionStoreFault =
  | 'Session store read failed; answering from the database'
  | 'Session store write failed';

/** What can fail on the connections auth opens outside Nest's injector. */
export type AuthConnectionFault = 'Redis connection error' | 'Idle database client dropped';

export type AuthFault =
  | DelegatedSessionFault
  | SessionStoreFault
  | AuthConnectionFault
  | 'OAuth token verification failed';

export interface AuthFaultLog<TFault extends AuthFault> {
  message: TFault;
  error: string;
}

export function authFaultLog<TFault extends AuthFault>(
  message: TFault,
  error: string,
): AuthFaultLog<TFault> {
  return { message, error };
}

export interface EmailNotEnqueuedLog {
  message: 'Could not enqueue an email';
  /** Which mail, by its job name: never whom it was for. */
  jobName: string;
  error: string;
}

export function emailNotEnqueuedLog(fields: {
  jobName: string;
  error: string;
}): EmailNotEnqueuedLog {
  return { message: 'Could not enqueue an email', jobName: fields.jobName, error: fields.error };
}
