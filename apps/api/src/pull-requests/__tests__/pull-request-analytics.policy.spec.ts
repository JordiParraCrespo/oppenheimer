import { describe, expect, it } from 'vitest';
import {
  analyticsWindow,
  barOf,
  bucketOf,
  daysOf,
  median,
  periodOf,
} from '../domain/pull-request-analytics.policy';

const NOW = new Date('2026-10-06T12:00:00.000Z');

describe('the analytics window', () => {
  it('places a moment in this period, the one before, or neither', () => {
    const window = analyticsWindow('week', NOW);
    expect(periodOf('2026-10-05T00:00:00.000Z', window)).toBe('current');
    expect(periodOf('2026-09-28T00:00:00.000Z', window)).toBe('previous');
    expect(periodOf('2026-09-01T00:00:00.000Z', window)).toBeNull();
    expect(periodOf(null, window)).toBeNull();
  });

  it('lists one day per day of the range, ending today', () => {
    const days = daysOf(analyticsWindow('week', NOW));
    expect(days).toHaveLength(7);
    expect(days.at(-1)).toBe('2026-10-06');
  });

  it('reads today as the last day against the day before, not as an empty range', () => {
    const window = analyticsWindow('today', NOW);
    expect(daysOf(window)).toEqual(['2026-10-06']);
    expect(periodOf('2026-10-06T08:00:00.000Z', window)).toBe('current');
    expect(periodOf('2026-10-05T08:00:00.000Z', window)).toBe('previous');
  });

  it('reads today as the reader’s calendar day, not the UTC one', () => {
    // 18:00 on Dec 5 in Los Angeles is already Dec 6 in UTC.
    const window = analyticsWindow(
      'today',
      new Date('2026-12-06T02:00:00Z'),
      'America/Los_Angeles',
    );
    expect(window.from.toISOString()).toBe('2026-12-05T08:00:00.000Z');
    expect(window.previousFrom.toISOString()).toBe('2026-12-04T08:00:00.000Z');
    expect(daysOf(window)).toEqual(['2026-12-05']);
    // Merged at noon there: in the figure, and in the one bar.
    const merged = '2026-12-05T20:00:00Z';
    expect(periodOf(merged, window)).toBe('current');
    expect(barOf(merged, window, bucketOf('today'))).toBe('2026-12-05');
    // 23:30 the evening before is yesterday's.
    expect(periodOf('2026-12-05T07:30:00Z', window)).toBe('previous');
  });

  it('starts today at local midnight on the day after a DST change, against a 23-hour yesterday', () => {
    // Clocks went forward in Los Angeles on Mar 8 2026: PST before, PDT after.
    const window = analyticsWindow(
      'today',
      new Date('2026-03-09T17:00:00Z'),
      'America/Los_Angeles',
    );
    expect(window.from.toISOString()).toBe('2026-03-09T07:00:00.000Z');
    expect(window.previousFrom.toISOString()).toBe('2026-03-08T08:00:00.000Z');
    expect(daysOf(window)).toEqual(['2026-03-09']);
  });

  it('starts today at local midnight in a half-hour zone', () => {
    // 05:40 on Dec 6 in Kolkata, UTC+5:30.
    const window = analyticsWindow('today', new Date('2026-12-06T00:10:00Z'), 'Asia/Kolkata');
    expect(window.from.toISOString()).toBe('2026-12-05T18:30:00.000Z');
    expect(window.previousFrom.toISOString()).toBe('2026-12-04T18:30:00.000Z');
    expect(daysOf(window)).toEqual(['2026-12-06']);
  });
});

describe('the median', () => {
  it('is what one stuck pull request cannot move', () => {
    expect(median([])).toBeNull();
    expect(median([1, 2, 900])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});
