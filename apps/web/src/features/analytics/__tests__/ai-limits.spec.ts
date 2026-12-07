import { describe, expect, it } from 'vitest';
import { formatInstant } from '../lib/ai-limits';

// Built in the zone the spec runs in, as the page formats in the reader's.
const at = (year: number, month: number, day: number, hour: number, minute = 0) =>
  new Date(year, month - 1, day, hour, minute).getTime();

describe('formatInstant', () => {
  // A tile's figure is a few words wide: a year and ":00" on every stamp cut it to an ellipsis.
  it('writes an instant this year as its day and hour alone', () => {
    expect(formatInstant(at(2026, 12, 8, 16), 'en-US', 2026)).toBe('Dec 8, 4 PM');
  });

  it('keeps the minutes when they are not on the hour', () => {
    expect(formatInstant(at(2026, 12, 8, 16, 37), 'en-US', 2026)).toBe('Dec 8, 4:37 PM');
  });

  it('names the year of an instant outside this year', () => {
    expect(formatInstant(at(2025, 12, 30, 9), 'en-US', 2026)).toBe('Dec 30, 2025, 9 AM');
  });

  it('keeps the minutes on a 24-hour clock, where a bare hour reads as a number', () => {
    expect(formatInstant(at(2026, 12, 8, 16), 'es', 2026)).toBe('8 dic, 16:00');
  });
});
