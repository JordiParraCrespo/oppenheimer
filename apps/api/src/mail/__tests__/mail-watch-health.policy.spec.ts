import { Duration, Time } from '@oppenheimer/backend-core';
import { watchFailureOf, watchStateOf } from '../domain/mail-watch.policy';

/**
 * How a watched Gmail account stands for its routines, from the
 * one row the poll keeps per account. What breaks it: a dropped grant, a
 * failing read or a reset history drawn as `ok`, so a routine that heard
 * nothing reads as "nothing changed" when nobody could look.
 */
const NOW = new Date('2026-11-29T12:00:00Z');
const at = (minutesAgo: number) =>
  Time.fromDate(NOW).subtract(Duration.minutes(minutesAgo)).toDate();
const check = (over: Partial<Parameters<typeof watchStateOf>[1] & object> = {}) => ({
  checkedAt: null,
  failedAt: null,
  failure: null,
  historyResetAt: null,
  ...over,
});

describe('watchStateOf', () => {
  it('says a revoked account is disconnected, whatever its last read said', () => {
    expect(watchStateOf('revoked', check({ checkedAt: at(1) }), NOW)).toBe('disconnected');
  });

  it('says an account never read is unchecked, not ok', () => {
    expect(watchStateOf('active', null, NOW)).toBe('unchecked');
    expect(watchStateOf('active', check(), NOW)).toBe('unchecked');
  });

  it('says the latest read failing is failing, until a later read works', () => {
    const failed = { failedAt: at(1), failure: 'unavailable' as const };
    expect(watchStateOf('active', check(failed), NOW)).toBe('failing');
    expect(watchStateOf('active', check({ ...failed, checkedAt: at(5) }), NOW)).toBe('failing');
    expect(watchStateOf('active', check({ ...failed, checkedAt: at(0) }), NOW)).toBe('ok');
    // The same poll read the account and then failed a tracked watch's read: failing.
    expect(watchStateOf('active', check({ ...failed, checkedAt: at(1) }), NOW)).toBe('failing');
  });

  it('says a history reset within the last day, and forgets it after', () => {
    expect(watchStateOf('active', check({ checkedAt: at(1), historyResetAt: at(60) }), NOW)).toBe(
      'history_reset',
    );
    expect(
      watchStateOf('active', check({ checkedAt: at(1), historyResetAt: at(25 * 60) }), NOW),
    ).toBe('ok');
  });

  it('puts a failing read before a reset: the newest problem is the one that holds', () => {
    expect(
      watchStateOf(
        'active',
        check({
          checkedAt: at(5),
          historyResetAt: at(5),
          failedAt: at(1),
          failure: 'rate_limited',
        }),
        NOW,
      ),
    ).toBe('failing');
  });
});

describe('watchFailureOf', () => {
  it("names a failure by mail's codes, anything else unavailable", () => {
    expect(watchFailureOf({ code: 'MAIL_001' })).toBe('disconnected');
    expect(watchFailureOf({ code: 'MAIL_008' })).toBe('rate_limited');
    expect(watchFailureOf({ code: 'MAIL_009' })).toBe('unavailable');
    expect(watchFailureOf(new Error('Gmail is down'))).toBe('unavailable');
  });
});
