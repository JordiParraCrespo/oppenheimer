import { describe, expect, it } from 'vitest';
import {
  activityRangeOf,
  activityWeeks,
  busiestHour,
  modelMarkOf,
  monthColumns,
  streaksOf,
} from '../screens/analytics/lib/analytics-year';

const day = (date: string, tokens = 0, attendedSeconds = 0) => ({ date, tokens, attendedSeconds });

// The grid is Monday-first columns ending on this week, and the read must stay
// within the API's year: a window a day longer is refused with 400.
describe('activityRangeOf', () => {
  it('starts on the Monday 51 weeks before this one and ends today', () => {
    // 2026-12-04 is a Friday; its week's Monday is 2026-11-30.
    expect(activityRangeOf('2026-12-04')).toEqual({
      from: '2025-12-08',
      to: '2026-12-04',
    });
  });

  it('never reads more than 364 days', () => {
    // A Sunday is the longest case: six days of the current week, then 51 full ones.
    const { from, to } = activityRangeOf('2026-12-06');
    expect((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1).toBe(364);
  });
});

describe('activityWeeks', () => {
  it('cuts the days into Monday-first weeks and leaves the days after today empty', () => {
    const days = [
      '2026-11-23',
      '2026-11-24',
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
    ].map((date) => day(date));
    const weeks = activityWeeks(days);
    expect(weeks).toHaveLength(2);
    expect(weeks[1]?.map((slot) => slot?.date ?? null)).toEqual([
      '2026-11-30',
      '2026-12-01',
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});

// A streak read off agents alone would miss a day you only read a session,
// and one that needed today would show 0 every morning before work starts.
describe('streaksOf', () => {
  it('counts a day with tokens or attended time, and keeps a streak that ended yesterday', () => {
    const days = [day('a', 5), day('b'), day('c', 1), day('d', 0, 30), day('e', 2), day('f')];
    expect(streaksOf(days)).toEqual({ longest: 3, current: 3 });
  });

  it('ends the current streak at the first idle day before yesterday', () => {
    expect(streaksOf([day('a', 1), day('b'), day('c')])).toEqual({ longest: 1, current: 0 });
  });
});

describe('monthColumns', () => {
  it('names a month over the week holding its 1st, dropping a name that would crowd the next', () => {
    const weeks = [
      [day('2026-10-26'), null, null, null, null, null, null],
      [day('2026-11-01'), null, null, null, null, null, null],
      [day('2026-11-08'), null, null, null, null, null, null],
      [day('2026-11-15'), null, null, null, null, null, null],
      [day('2026-11-22'), null, null, null, null, null, null],
      [day('2026-11-29'), day('2026-11-30'), day('2026-12-01'), null, null, null, null],
    ];
    expect(monthColumns(weeks)).toEqual([
      { column: 1, date: '2026-11-01' },
      { column: 5, date: '2026-12-01' },
    ]);
    expect(
      monthColumns([
        weeks[4],
        weeks[5],
        [day('2026-12-07'), null, null, null, null, null, null],
        [day('2027-01-01'), null, null, null, null, null, null],
      ]),
    ).toEqual([{ column: 3, date: '2027-01-01' }]);
  });
});

describe('busiestHour', () => {
  it('is the hour with the most, and none when nothing was written', () => {
    const hours = Array.from({ length: 24 }, (_, hour) => (hour === 13 ? 9 : hour === 9 ? 4 : 0));
    expect(busiestHour(hours)).toBe(13);
    expect(busiestHour(Array.from({ length: 24 }, () => 0))).toBeNull();
  });
});

describe('modelMarkOf', () => {
  it('draws a model with its maker’s agent mark, and none for one no mark stands for', () => {
    expect(modelMarkOf('claude-opus-4-5-20251101')).toBe('claude-code');
    expect(modelMarkOf('gpt-5-codex')).toBe('codex');
    expect(modelMarkOf('o3-mini')).toBe('codex');
    expect(modelMarkOf('mystery-model')).toBeNull();
  });
});
