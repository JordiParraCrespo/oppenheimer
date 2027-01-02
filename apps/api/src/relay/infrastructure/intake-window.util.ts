import { Duration } from '@oppenheimer/backend-core';

const MINUTE_MS = Duration.minutes(1).toMilliseconds();

/**
 * The ones of `taken` that count against the minute before `now`, all read off
 * the monotonic clock (`performance.now()`): the wall clock being set neither
 * empties the window nor holds it shut.
 */
export function withinMinute(taken: readonly number[], now: number): number[] {
  return taken.filter((at) => now - at < MINUTE_MS);
}
