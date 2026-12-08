import type { WorkAnalytics } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { calendarAxis, measuredTodo, throughputBars } from '../lib/work-analytics';

const daysFrom = (start: string, count: number) =>
  Array.from({ length: count }, (_, i) =>
    new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10),
  );

const analytics = (days: string[], patch: Partial<WorkAnalytics> = {}): WorkAnalytics =>
  ({
    days,
    createdByDay: days.map(() => 1),
    completedByPersonByDay: days.map(() => 2),
    completedByAgentByDay: days.map(() => 0),
    todo: [],
    ...patch,
  }) as unknown as WorkAnalytics;

describe('the Work tab’s throughput bars', () => {
  it('draws a bar a day over a fortnight', () => {
    const { weekly, bars } = throughputBars(analytics(daysFrom('2026-11-08', 14)));
    expect(weekly).toBe(false);
    expect(bars).toHaveLength(14);
  });

  // Thirty groups of three bars are hairlines on a phone, with their dates on top of each other.
  it('sums a month into a bar a week', () => {
    const { weekly, bars } = throughputBars(analytics(daysFrom('2026-11-08', 30)));
    expect(weekly).toBe(true);
    expect(bars.map((bar) => bar.start)).toEqual([
      '2026-11-02',
      '2026-11-09',
      '2026-11-16',
      '2026-11-23',
      '2026-11-30',
      '2026-12-07',
    ]);
  });

  // Ninety days of three bars each is a smear; a quarter reads by the week.
  it('sums a quarter into a bar a week, from Monday', () => {
    const { weekly, bars } = throughputBars(analytics(daysFrom('2026-09-09', 90)));
    expect(weekly).toBe(true);
    expect(bars[0]).toEqual({
      start: '2026-09-07',
      values: { created: 5, byYou: 10, byAgents: 0 },
    });
    expect(bars.reduce((sum, bar) => sum + bar.values.created, 0)).toBe(90);
  });
});

// "Nov 10" under every other bar overlaps its neighbour at a phone's width; a day number does not.
describe('the Work tab’s bar axis', () => {
  it('labels a bar with its day of the month, and names the month under the first bar in it', () => {
    expect(calendarAxis(['2026-10-26', '2026-11-02', '2026-11-09'], 'en')).toEqual([
      { label: '26', sublabel: 'Oct' },
      { label: '2', sublabel: 'Nov' },
      { label: '9', sublabel: undefined },
    ]);
  });
});

describe('the To do chart', () => {
  it('leaves out the days before TODO days were logged instead of drawing them as none', () => {
    const todo = [
      { day: '2026-12-05', planned: null, done: null },
      { day: '2026-12-06', planned: 0, done: 0 },
      { day: '2026-12-07', planned: 3, done: 2 },
    ];
    expect(measuredTodo(analytics([], { todo })).map((day) => day.day)).toEqual([
      '2026-12-06',
      '2026-12-07',
    ]);
  });
});
