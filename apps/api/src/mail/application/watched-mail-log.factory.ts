/**
 * The structured records the watched-mail poll hands its logger, one builder
 * per event. Each takes only the operational fields it names, so the
 * account's address, a watch's query, what arrived or an error's detail
 * cannot ride along into the log.
 */

export interface WatchedMailUnreadableLog {
  message: 'A watched Gmail account could not be read';
  connectionId: string;
  error: string;
}

/** `error` is an `AppError`'s catalog title, never its detail, or a fault's own message. */
export function watchedMailUnreadableLog(fields: {
  connectionId: string;
  error: string;
}): WatchedMailUnreadableLog {
  return {
    message: 'A watched Gmail account could not be read',
    connectionId: fields.connectionId,
    error: fields.error,
  };
}

export interface TrackedMailUnreadableLog {
  message: 'A tracked mail watch could not be read';
  connectionId: string;
  triggerId: string;
  error: string;
}

/** `error` is an `AppError`'s catalog title, never its detail, or a fault's own message. */
export function trackedMailUnreadableLog(fields: {
  connectionId: string;
  triggerId: string;
  error: string;
}): TrackedMailUnreadableLog {
  return {
    message: 'A tracked mail watch could not be read',
    connectionId: fields.connectionId,
    triggerId: fields.triggerId,
    error: fields.error,
  };
}
