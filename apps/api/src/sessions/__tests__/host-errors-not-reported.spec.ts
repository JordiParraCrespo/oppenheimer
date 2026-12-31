import { AppError } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { SessionErrors } from '../domain/sessions.errors';

/**
 * Which of the sessions' failures reach the error tracker. A host that is offline or slow is
 * its owner's to fix, and was reported on every request that met it (OPPENHEIMER-API-1 and -F).
 * That an error so marked is logged and not sent is `all-exceptions.filter.spec.ts`.
 */
describe('what the sessions report of a host', () => {
  it('marks the 5xx of an offline or slow host as not reported, and no other', () => {
    const unreported = Object.entries(SessionErrors)
      .filter(([, entry]) => !new AppError(entry).reported)
      .map(([key]) => key);

    expect(unreported.sort()).toEqual([
      'DECISION_HOST_OFFLINE',
      'FOLDERS_HOST_OFFLINE',
      'FOLDERS_TIMED_OUT',
      'HOST_OFFLINE',
      'HOST_PREFERENCES_OFFLINE',
      'HOST_PREFERENCES_TIMED_OUT',
    ]);
  });
});
