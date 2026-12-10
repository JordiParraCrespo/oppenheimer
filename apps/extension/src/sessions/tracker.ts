import { canonicalCloudId } from './cloud-id';
import { type CloudSessionRecord, NEEDS_YOU, type TrackedSession, toTracked } from './session';

export type TrackedSessions = Record<string, TrackedSession>;

/**
 * Fold a batch of session records into what is tracked. `complete`: the batch
 * is the whole list, so a session missing from it was archived or deleted. A
 * single session, or a later page, is not complete.
 */
export function ingest(
  previous: TrackedSessions,
  records: CloudSessionRecord[],
  complete: boolean,
): TrackedSessions {
  const sessions: TrackedSessions = complete ? {} : { ...previous };

  for (const record of records) {
    const tracked = toTracked(record);
    if (!tracked) {
      delete sessions[canonicalCloudId(record.id)];
      continue;
    }
    sessions[tracked.id] = tracked;
  }

  return sessions;
}

export function needsYouCount(sessions: TrackedSessions) {
  return Object.values(sessions).filter((session) => NEEDS_YOU.has(session.state)).length;
}

/** Newest activity first; a session with no time at all goes last. */
export function byRecent(a: TrackedSession, b: TrackedSession) {
  return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
}
