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
    [{ kind: 'stale', issuedAt: at } as const, 'The latest forecast is too old to use'],
    [{ kind: 'outside', coverage: null } as const, 'The forecast held no hourly values'],
    [
      { kind: 'outside', coverage: { start: at, end: at } } as const,
      'The forecast does not reach that time',
    ],
  ])('says why of %j', (answer, reason) => {
    expect(noForecastReason(answer)).toBe(reason);
  });
});
