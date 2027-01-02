import { listOf, parsedRecordOf, recordOf } from '@oppenheimer/shared/json';
import type { RefusalReader } from '../upstream-limiter';

/**
 * What a call to Google counts against: one Google account (a connection, so a
 * person with several has a bucket per account, and one paused account does
 * not stop the others), and the project every account shares.
 */
export type GoogleBucket = 'project' | `connection:${string}`;

/** Google's per-project quota: every connected account draws on it. */
export const GOOGLE_PROJECT_BUCKET: GoogleBucket = 'project';

/** The buckets a call made with a connection's grant counts against. */
export function googleBucketsOf(connectionId: string): GoogleBucket[] {
  return [`connection:${connectionId}`, GOOGLE_PROJECT_BUCKET];
}

/**
 * Which quota a refusal counts against: `either` reads the reason Google
 * named; `person` pauses only the account, as a send does, since Gmail's
 * sending limit is the person's whatever reason it gives.
 */
export type GoogleQuota = 'person' | 'either';

/** Google's reasons for a per-person quota refusal, and for a per-project one. */
const PERSON_REASONS = new Set(['userRateLimitExceeded']);
const PROJECT_REASONS = new Set(['rateLimitExceeded', 'quotaExceeded', 'dailyLimitExceeded']);

/**
 * Google names a quota refusal in `error.errors[].reason` or `error.status`
 * (`RESOURCE_EXHAUSTED`), and sends it as a 403 as often as a 429. A
 * per-person reason pauses the grant; a per-project one pauses every grant.
 */
export function readQuotaRefusal(personBucket: GoogleBucket, quota: GoogleQuota): RefusalReader {
  return (errorBody) => {
    const error = recordOf(parsedRecordOf(errorBody).error);
    const reasons = listOf(error.errors).map((entry) => String(recordOf(entry).reason ?? ''));
    const person = reasons.some((reason) => PERSON_REASONS.has(reason));
    const project =
      reasons.some((reason) => PROJECT_REASONS.has(reason)) ||
      error.status === 'RESOURCE_EXHAUSTED';
    if (!person && !project) return { limited: false };
    return {
      limited: true,
      bucket: person || quota === 'person' ? personBucket : GOOGLE_PROJECT_BUCKET,
    };
  };
}
