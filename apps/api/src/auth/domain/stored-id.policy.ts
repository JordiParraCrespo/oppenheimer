import type { BotId, OrganizationId, ProjectId, SessionId, UserId } from '@oppenheimer/shared';

/*
 * Whether a value we stored ourselves (a session, a job's payload, a logged
 * change) holds an id of the kind the caller reads there. It was typed when it
 * was written, so any text but the empty one is an id, and one that is not a
 * uuid goes on to where it is read. What a client sends is parsed with the
 * kind's schema of `@oppenheimer/shared` instead.
 *
 * The bodies of Better Auth's own admin calls are read with `isUserId` too:
 * Postgres takes spellings of a uuid that the schema refuses, and an id we did
 * not recognise would get past the superadmin guard.
 */

export function isUserId(value: unknown): value is UserId {
  return isStoredId(value);
}

export function isOrganizationId(value: unknown): value is OrganizationId {
  return isStoredId(value);
}

export function isProjectId(value: unknown): value is ProjectId {
  return isStoredId(value);
}

export function isBotId(value: unknown): value is BotId {
  return isStoredId(value);
}

/** A work session's id, not a sign-in's. */
export function isSessionId(value: unknown): value is SessionId {
  return isStoredId(value);
}

function isStoredId(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}
