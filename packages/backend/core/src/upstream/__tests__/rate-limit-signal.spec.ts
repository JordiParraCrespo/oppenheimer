import { describe, expect, it } from 'vitest';
import { Duration } from '../../time/duration';
import { Time } from '../../time/time';
import { readRateLimit } from '../rate-limit-signal';

/**
 * Providers spell their limits differently, and a misread one either hammers a
 * provider that said stop or pauses one that did not. These pin each spelling.
 */

const NOW = Date.parse('2026-10-06T12:00:00.000Z');
const later = (seconds: number) =>
  Time.fromEpochMilliseconds(NOW).add(Duration.seconds(seconds)).toDate();

function answer(status: number, headers: Record<string, string> = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { status, headers: { get: (name: string) => lower[name.toLowerCase()] ?? null } };
}

describe('readRateLimit', () => {
  it('reads GitHub’s exhausted primary limit: a 403 with no calls left, reset in epoch seconds', () => {
    const reset = NOW / 1000 + 900;
    const signal = readRateLimit(
      answer(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) }),
      { now: NOW },
    );

    expect(signal).toEqual({ limited: true, remaining: 0, resetAt: new Date(reset * 1000) });
  });

  it('does not take a plain 403 — a permission refusal — for a rate limit', () => {
    expect(
      readRateLimit(answer(403, { 'x-ratelimit-remaining': '4999' }), { now: NOW }).limited,
    ).toBe(false);
  });

  it('prefers Retry-After over a window reset, in seconds or as a date', () => {
    const inSeconds = readRateLimit(
      answer(429, { 'retry-after': '30', 'x-ratelimit-reset': String(NOW / 1000 + 900) }),
      { now: NOW },
    );
    const asDate = readRateLimit(answer(429, { 'retry-after': 'Tue, 06 Oct 2026 12:02:00 GMT' }), {
      now: NOW,
    });

    expect(inSeconds.resetAt).toEqual(later(30));
    expect(asDate.resetAt).toEqual(new Date('2026-10-06T12:02:00.000Z'));
  });

  it('reads a reset that is seconds from now, and the IETF draft’s structured field', () => {
    expect(readRateLimit(answer(429, { 'x-ratelimit-reset': '12' }), { now: NOW }).resetAt).toEqual(
      later(12),
    );
    expect(readRateLimit(answer(200, { ratelimit: '"default";r=0;t=30' }), { now: NOW })).toEqual({
      limited: false,
      remaining: 0,
      resetAt: later(30),
    });
  });

  it('takes an X-RateLimit-Reset for epoch seconds only past 10⁹', () => {
    const resetOf = (value: string) =>
      readRateLimit(answer(429, { 'x-ratelimit-reset': value }), { now: NOW }).resetAt;

    expect(resetOf('1000000000')).toEqual(later(1_000_000_000));
    expect(resetOf('1000000001')).toEqual(new Date('2001-09-09T01:46:41.000Z'));
  });

  it('cuts a header’s fraction of a millisecond, and reads no moment a Date cannot hold', () => {
    const resetOf = (value: string) =>
      readRateLimit(answer(429, { 'retry-after': value }), { now: NOW }).resetAt;

    expect(resetOf('0.0015')).toEqual(new Date(NOW + 1));
    expect(resetOf('1e15')).toBeNull();
  });

  it('reads RateLimit-Reset as seconds from now, the only unit the IETF draft defines', () => {
    // A provider that sent epoch seconds here would pause for ~56 years and be
    // capped by the pause; this pins the unit, so changing it fails a test.
    expect(readRateLimit(answer(429, { 'ratelimit-reset': '45' }), { now: NOW }).resetAt).toEqual(
      later(45),
    );
  });

  it('takes the adapter’s reading of the body for a refusal no header explains', () => {
    // GitHub's secondary limit: a 403 with no rate header at all.
    expect(readRateLimit(answer(403), { now: NOW, bodyLimited: true }).limited).toBe(true);
    expect(readRateLimit(answer(403), { now: NOW }).limited).toBe(false);
    // A success is never a refusal, whatever the adapter thought of its body.
    expect(readRateLimit(answer(200), { now: NOW, bodyLimited: true }).limited).toBe(false);
  });

  it('reports a successful answer’s remaining budget, so the last call can pause the next', () => {
    expect(
      readRateLimit(answer(200, { 'x-ratelimit-remaining': '0' }), { now: NOW }),
    ).toMatchObject({
      limited: false,
      remaining: 0,
    });
  });

  // What breaks this: an invalid Date, which pauses the bucket for good and fails to serialize.
  it.each([
    ['retry-after', '99999999999999999'],
    ['x-ratelimit-reset', '99999999999999999'],
    ['ratelimit-reset', '99999999999999999'],
  ])('reads a %s no Date can hold as naming no moment', (name, value) => {
    expect(readRateLimit(answer(429, { [name]: value }), { now: NOW })).toMatchObject({
      limited: true,
      resetAt: null,
    });
  });
});
