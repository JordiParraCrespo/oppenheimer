import { GOOGLE_CALENDAR_ACCOUNTS_MAX } from '@oppenheimer/shared';
import type { CalendarConnectionEntity, CalendarGrantProps } from './calendar-connection.entity';

/** Whether a person holding `held` accounts may connect one more (five at most). */
export function canConnectAnotherAccount(held: number): boolean {
  return held < GOOGLE_CALENDAR_ACCOUNTS_MAX;
}

/**
 * The colour a new account takes: the lowest index none of the person's other
 * accounts holds. Picked once and never reassigned, so removing an account
 * frees its colour without moving anyone else's. Null when every one is taken.
 */
export function nextColorIndex(taken: readonly number[]): number | null {
  const held = new Set(taken);
  for (let index = 0; index < GOOGLE_CALENDAR_ACCOUNTS_MAX; index += 1) {
    if (!held.has(index)) return index;
  }
  return null;
}

/**
 * The one of a person's accounts a fresh grant is for: the one Google's `sub`
 * names, before a row kept without a subject that has its address.
 */
export function heldAccountOf(
  held: readonly CalendarConnectionEntity[],
  grant: CalendarGrantProps,
): CalendarConnectionEntity | undefined {
  const same = held.filter((row) => row.isAccountOf(grant));
  return same.find((row) => row.accountSubject !== null) ?? same[0];
}
