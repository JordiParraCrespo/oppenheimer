import { describe, expect, it } from 'vitest';
import { noForecastReason } from '../domain/weather-forecast.policy';

/**
 * Why there is no forecast, on the call's line in the chat. What breaks this:
 * a forecast too old to use, or one with no hours in it, drawn as one that
 * came or given another cause.
 */
describe('noForecastReason', () => {
  const at = new Date('2026-11-29T08:00:00Z');

  it.each([
    [{ kind: 'stale', issuedAt: at } as const, 'forecastStale'],
    [{ kind: 'outside', coverage: null } as const, 'forecastEmpty'],
    [{ kind: 'outside', coverage: { start: at, end: at } } as const, 'forecastOutside'],
  ])('says why of %j', (answer, code) => {
    expect(noForecastReason(answer)).toEqual({ code, values: {} });
  });
});
