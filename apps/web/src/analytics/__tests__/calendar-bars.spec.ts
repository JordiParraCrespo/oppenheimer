import { describe, expect, it } from 'vitest';
import { calendarBars } from '../lib/calendar-bars';

const daysFrom = (first: string, count: number) =>
  Array.from({ length: count }, (_, i) => {
    const date = new Date(`${first}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + i);
    return date.toISOString().slice(0, 10);
  });

// A month of day bars was hairlines under labels drawn over each other; past
// a fortnight the charts draw a bar a week, and the readout must say so, or a
// week's total reads as one day's.
describe('calendarBars', () => {
  const weekOf = (date: string) => `Week of ${date}`;

  it('draws a bar a day up to a fortnight, named by its day', () => {
    const days = daysFrom('2026-12-01', 7);
    const { weekly, bars } = calendarBars(days, { calls: [1, 2, 3, 4, 5, 6, 7] }, 'en', weekOf);

    expect(weekly).toBe(false);
    expect(bars).toHaveLength(7);
    expect(bars[0]?.readoutLabel).not.toMatch(/^Week of/);
  });

  it('draws a bar a week past a fortnight, summing its days and naming the week', () => {
    const days = daysFrom('2026-11-08', 30);
    const { weekly, bars } = calendarBars(days, { calls: days.map(() => 1) }, 'en', weekOf);

    expect(weekly).toBe(true);
    expect(bars.reduce((sum, bar) => sum + (bar.values.calls ?? 0), 0)).toBe(30);
    expect(bars.every((bar) => bar.readoutLabel.startsWith('Week of'))).toBe(true);
    expect(bars.length).toBeLessThanOrEqual(6);
  });
});
