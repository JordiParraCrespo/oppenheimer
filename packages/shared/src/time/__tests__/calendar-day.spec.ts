import { describe, expect, it } from 'vitest';
import {
  addCalendarDays,
  calendarDayIn,
  calendarDaysBetween,
  calendarDaysCovered,
  lastCalendarDaysOf,
  mondayOf,
} from '../calendar-day.js';

describe('calendar days', () => {
  // Regression: the day read in UTC, so somebody in Tokyo is shown yesterday's tasks until 9 in the morning.
  it.each([
    ['Asia/Tokyo', '2027-01-01'],
    ['UTC', '2026-12-31'],
    ['America/Santiago', '2026-12-31'],
  ])('one instant is a day of its own in %s', (timeZone, expected) => {
    expect(calendarDayIn(new Date('2026-12-31T16:30:00Z'), timeZone)).toBe(expected);
  });

  it.each([
    ['2026-12-31', 1, '2027-01-01'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2026-03-01', -1, '2026-02-28'],
    // Europe's clocks change on 29 March and 25 October 2026.
    ['2026-03-28', 2, '2026-03-30'],
    ['2026-10-24', 2, '2026-10-26'],
  ])('%s moved %i days is %s', (day, count, expected) => {
    expect(addCalendarDays(day, count)).toBe(expected);
    expect(calendarDaysBetween(day, expected)).toBe(count);
  });

  it('counts no days between a day and itself, and NaN for a day that is none', () => {
    expect(calendarDaysBetween('2026-01-01', '2026-01-01')).toBe(0);
    expect(calendarDaysBetween('2026-01-01', 'soon')).toBeNaN();
  });

  // A range of one day covers a day: off by one here, every range limit is a day out.
  it('counts both ends of a range', () => {
    expect(calendarDaysCovered('2026-01-01', '2026-01-01')).toBe(1);
    expect(calendarDaysCovered('2026-01-01', '2026-01-31')).toBe(31);
  });

  // The console asks for a picked period as it comes out of here: a day too many, and the API refuses it.
  it.each([
    [
      'of exactly the most days stays whole',
      '2026-01-01',
      '2026-01-07',
      '2026-01-01',
      '2026-01-07',
    ],
    ['a day longer loses its first', '2026-01-01', '2026-01-08', '2026-01-02', '2026-01-08'],
    ['picked backwards is put in order', '2026-01-07', '2026-01-01', '2026-01-01', '2026-01-07'],
  ])('a range %s', (_range, from, to, first, last) => {
    expect(lastCalendarDaysOf(from, to, 7)).toEqual({ from: first, to: last });
  });

  it.each([
    ['2026-12-28', '2026-12-28'],
    ['2026-12-27', '2026-12-21'],
    ['2027-01-01', '2026-12-28'],
  ])('puts %s in the week of Monday %s', (day, monday) => {
    expect(mondayOf(day)).toBe(monday);
  });
});
