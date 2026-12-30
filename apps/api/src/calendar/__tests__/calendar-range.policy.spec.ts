import { describe, expect, it } from 'vitest';
import { isReadableRange } from '../domain/calendar-range.policy';

// The schema leaves this to the API, for all three of the calendar's reads.
describe('isReadableRange', () => {
  it.each([
    ['one day', '2026-01-01', '2026-01-01', true],
    ['62 days, the most', '2026-01-01', '2026-03-03', true],
    ['63 days', '2026-01-01', '2026-03-04', false],
    ['a range that ends the day before it starts', '2026-01-02', '2026-01-01', false],
  ])('%s', (_range, from, to, readable) => {
    expect(isReadableRange(from, to)).toBe(readable);
  });
});
