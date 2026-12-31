import { Duration, Time } from '@oppenheimer/shared/time';

/**
 * The first instant a run may have been dispatched at and still be within its limit
 * (`maxRunSeconds`). One dispatched exactly then is at its limit, not past it: it
 * holds its place, and nothing stops it yet.
 */
export function runLimitCutoff(maxRunSeconds: number, now: Date): Date {
  return Time.fromDate(now).subtract(Duration.seconds(maxRunSeconds)).toDate();
}

/** Whether a run still live is past its limit: it is stopped, and holds no place. */
export function isPastRunLimit(dispatchedAt: Date, maxRunSeconds: number, now: Date): boolean {
  return dispatchedAt.getTime() < runLimitCutoff(maxRunSeconds, now).getTime();
}
