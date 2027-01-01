import { Duration, Time } from '@oppenheimer/shared/time';
import { describe, expect, it } from 'vitest';
import {
  isGivenUp,
  isUnread,
  MAX_FILL_FAILURES,
  nextReconcileAt,
  type PendingPull,
  type ReconcileOutcome,
} from '../domain/pull-request-sync.policy';

/**
 * What the queue says was not read. Said too early it warns of a pull request
 * the next pass reads; not said, the list looks whole while one is missing.
 */
const pending = (props: Partial<PendingPull> = {}): PendingPull => ({
  number: 7,
  updatedAt: '2026-12-07T09:00:00Z',
  ...props,
});

describe('nextReconcileAt', () => {
  // Breaks when a limit is asked again at the usual pace, or any other refusal waits like one.
  it.each<[ReconcileOutcome, number]>([
    [{ kind: 'partial' }, 1],
    [{ kind: 'whole' }, 5],
    [{ kind: 'incomplete' }, 5],
    [{ kind: 'refused', refusal: 'forbidden' }, 5],
    [{ kind: 'refused', refusal: 'rate_limited' }, 15],
  ])('comes back after %j in %i minutes', (outcome, minutes) => {
    const now = new Date('2026-12-07T09:00:00Z');
    const next = Time.fromDate(now).add(Duration.minutes(minutes)).toDate();
    expect(nextReconcileAt(outcome, now)).toEqual(next);
  });
});

describe('a pull request the walk has not read', () => {
  it('is given up on after its last failure, and called unread from there', () => {
    const trying = pending({ failures: MAX_FILL_FAILURES - 1 });
    const lost = pending({ failures: MAX_FILL_FAILURES });
    expect([isGivenUp(trying), isUnread(trying)]).toEqual([false, false]);
    expect([isGivenUp(lost), isUnread(lost)]).toEqual([true, true]);
  });

  it('is not unread because it waits its turn, but is when an earlier walk gave up on it', () => {
    expect(isUnread(pending())).toBe(false);
    expect(isUnread(pending({ unread: true }))).toBe(true);
    expect(isGivenUp(pending({ unread: true }))).toBe(false);
  });
});
