import { Duration, type Time } from '@oppenheimer/backend-core';

const MINUTE = Duration.minutes(1);

/** The ones of `taken` that count against the minute before `now`. */
export function withinMinute(taken: readonly Time[], now: Time): Time[] {
  const since = now.subtract(MINUTE);
  return taken.filter((at) => at.isAfter(since));
}
