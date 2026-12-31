import { Duration, Time } from '@oppenheimer/shared/time';
import { describe, expect, it } from 'vitest';
import {
  assertionLifetimeRefusal,
  replayWindowSeconds,
} from '../domain/pairing/host-assertion.policy';

/**
 * The times of a runner's boot assertion: five minutes of life, thirty seconds
 * of skew. An edge moved out accepts a token no runner minted, or forgets a used
 * one while it could still be sent again; moved in, it refuses a slow dial.
 */
const NOW = new Date('2026-12-07T09:00:00Z');
const at = (seconds: number) =>
  Time.fromDate(NOW)
    .add(Duration.milliseconds(seconds * 1000))
    .toDate();
const refusal = (issued: number, expires: number) =>
  assertionLifetimeRefusal({ issuedAt: at(issued), expiresAt: at(expires), now: NOW });

describe('an assertion’s times', () => {
  it.each([
    ['one just minted', 0, 300, null],
    ['one past its expiry by less than the skew', -300, -29, null],
    ['one past its expiry by the skew', -300, -30, 'expired'],
    ['one with the whole life and the skew left', 0, 330, null],
    ['one with a second more left', 1, 331, 'lives longer than a boot token'],
    ['one that claims the whole life and the skew', -200, 130, null],
    [
      'an old one with a boot token’s life left',
      -31,
      300,
      'minted with a longer life than a boot token',
    ],
    ['one issued ahead of us by the skew', 30, 300, null],
    ['one issued further ahead', 31, 300, 'issued in the future'],
  ])('%s, issued at %ds and expiring at %ds, is refused as %s', (_what, issued, expires, why) => {
    expect(refusal(issued, expires)).toBe(why);
  });
});

describe('the replay window', () => {
  it('is what is left of the assertion, a part of a second counted whole, and the skew', () => {
    expect(replayWindowSeconds(at(300), NOW)).toBe(330);
    expect(replayWindowSeconds(at(10.2), NOW)).toBe(41);
  });

  it('is never less than a second', () => {
    expect(replayWindowSeconds(at(-29.5), NOW)).toBe(1);
    expect(replayWindowSeconds(at(-60), NOW)).toBe(1);
  });
});
