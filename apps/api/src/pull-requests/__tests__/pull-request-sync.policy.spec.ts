import { describe, expect, it } from 'vitest';
import {
  isGivenUp,
  isUnread,
  MAX_FILL_FAILURES,
  type PendingPull,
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
