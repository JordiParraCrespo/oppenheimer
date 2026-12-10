import { describe, expect, it } from 'vitest';
import { dayOrWeekBars } from './day-or-week-bars';

const daysFrom = (start: string, count: number) =>
  Array.from({ length: count }, (_, i) =>
    new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10),
  );

// A month of grouped bars a day is hairlines with their dates on top of each other; past a fortnight it reads by the week.
describe('a bar chart’s day or week bars', () => {
  it('keeps a bar a day up to a fortnight', () => {
    const days = daysFrom('2026-11-08', 14);
    const { weekly, bars } = dayOrWeekBars(days, { a: days.map(() => 1) });
    expect(weekly).toBe(false);
    expect(bars.map((bar) => bar.start)).toEqual(days);
    expect(bars.every((bar) => bar.values.a === 1)).toBe(true);
  });

  it('sums each series into a bar a week past a fortnight, from the Monday of the first day', () => {
    const days = daysFrom('2026-11-08', 15);
    const { weekly, bars } = dayOrWeekBars(days, {
      a: days.map(() => 1),
      b: days.map((_, i) => i),
    });
    expect(weekly).toBe(true);
    // Nov 8 is a Sunday: its week began on Nov 2 and holds one day of the range.
    expect(bars).toEqual([
      { start: '2026-11-02', values: { a: 1, b: 0 } },
      { start: '2026-11-09', values: { a: 7, b: 1 + 2 + 3 + 4 + 5 + 6 + 7 } },
      { start: '2026-11-16', values: { a: 7, b: 8 + 9 + 10 + 11 + 12 + 13 + 14 } },
    ]);
  });

  it('counts a day a series has no value for as none', () => {
    const { bars } = dayOrWeekBars(['2026-11-08', '2026-11-09'], { a: [3] });
    expect(bars.map((bar) => bar.values.a)).toEqual([3, 0]);
  });
});
