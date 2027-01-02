import { Duration, Time } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { limitBucketMs, planLimits } from '../domain/plan-limits.policy';
import type { PlanSample } from '../domain/plan-share.policy';

const BEGAN = Time.fromDate(new Date('2026-12-01T00:00:00Z'));
const START = BEGAN.toEpochMilliseconds();
const HOUR = Duration.hours(1).toMilliseconds();

/** Where the range is `days` and `hours` on from its start, as the readings carry an instant. */
const at = (days: number, hours = 0): number =>
  BEGAN.add(Duration.days(days)).add(Duration.hours(hours)).toEpochMilliseconds();

const sample = (
  window: PlanSample['window'],
  observedAt: number,
  usedPercent: number,
  resetsAt: number | null,
): PlanSample => ({
  hostId: testId('host-a'),
  agent: 'claude-code',
  window,
  observedAt,
  usedPercent,
  resetsAt,
});

/** A week's range, read at `now`, hour by hour. */
const read = (readings: PlanSample[], now = at(3)) =>
  planLimits(readings, { start: START, end: at(7), now, bucketMs: HOUR });

describe('planLimits, this week’s pace', () => {
  // The weekly window began on Dec 1 and resets on Dec 8; 40% two days in is
  // 20 points a day, full on Dec 6. Regression: a pace from the range's start
  // rather than the window's would date the run-out by the range picked.
  it('dates the day the week runs out at the pace since the window began', () => {
    const [pace] = read([sample('seven_day', at(2), 40, at(7))]).pace;
    expect(pace).toMatchObject({ status: 'runsOut', gap: null, usedPercent: 40 });
    expect(pace?.perDay).toBeCloseTo(20);
    expect(pace?.runsOutAt).toBe(at(5));
  });

  // 20% in two days is 70% by the reset: it lasts the week, and no date is
  // given, since a date past the reset would read as a warning.
  it('says a week that lasts at this pace does not run out', () => {
    const [pace] = read([sample('seven_day', at(2), 20, at(7))]).pace;
    expect(pace).toMatchObject({ status: 'doesNotRunOut', runsOutAt: null });
    expect(pace?.projectedPercent).toBeCloseTo(70);
  });

  // 40% on Dec 3 projects a run-out on Dec 6; read on Dec 7 with nothing
  // since, that date is behind us and the week was never seen full.
  // Regression: the tab forecast a run-out that had already passed.
  it('reads no pace when the run-out date it would give has already passed', () => {
    const [pace] = read([sample('seven_day', at(2), 40, at(7))], at(6)).pace;
    expect(pace).toMatchObject({ status: 'notMeasured', gap: 'stale', runsOutAt: null });
  });

  // 40% on Dec 3 and still 40% on Dec 7: the week slowed to about 6.7
  // points a day and lasts. Regression: the later reading at the same level
  // was dropped as stale, so the pace kept Dec 3's date and read as stale.
  it('paces from the latest reading when the level has not moved', () => {
    const [pace] = read(
      [sample('seven_day', at(2), 40, at(7)), sample('seven_day', at(6), 40, at(7))],
      at(6, 1),
    ).pace;
    expect(pace).toMatchObject({ status: 'doesNotRunOut', observedAt: at(6) });
    expect(pace?.perDay).toBeCloseTo(40 / 6);
  });

  it('dates a week already full by the reading that first said so', () => {
    const [pace] = read([
      sample('seven_day', at(2), 90, at(7)),
      sample('seven_day', at(2, 5), 100, at(7)),
    ]).pace;
    expect(pace).toMatchObject({ status: 'ranOut', runsOutAt: at(2, 5) });
  });

  // Not measured is not zero: an agent that gives no reset time, or a week
  // that reset after its last reading, has no pace to draw. Regression: a
  // window that ended read as 0% used and "does not run out".
  it('reads no pace without a reset time, or once the window has ended unread', () => {
    expect(read([sample('seven_day', at(1), 30, null)]).pace[0]).toMatchObject({
      status: 'notMeasured',
      gap: 'noReset',
    });
    const ended = read([sample('seven_day', at(1), 30, at(2))], at(3));
    expect(ended.pace[0]).toMatchObject({ status: 'notMeasured', gap: 'windowEnded' });
  });

  it('reads no pace for an account that reports only the 5-hour window', () => {
    expect(read([sample('five_hour', at(0, 1), 30, at(0, 5))]).pace).toEqual([]);
  });
});

describe('planLimits, the windows over the range', () => {
  // Two 5-hour windows, the first filled: one of two reached its limit, and
  // its reset is marked where it reset, not where the next reading came.
  it('counts the windows that reached 100% and marks each reset', () => {
    const [series] = read([
      sample('five_hour', at(0, 1), 60, at(0, 5)),
      sample('five_hour', at(0, 3), 100, at(0, 5)),
      sample('five_hour', at(0, 7), 20, at(0, 10)),
    ]).series;
    expect(series).toMatchObject({ windows: 2, windowsFull: 1 });
    expect(series?.resets).toEqual([at(0, 5), at(0, 10)]);
  });

  // An idle session can write a lower, stale figure of the same window.
  // Regression: drawing it dropped the curve as if the window had reset.
  it('keeps the curve at the window’s highest through a stale lower reading', () => {
    const [series] = read([
      sample('five_hour', at(0, 1), 60, at(0, 5)),
      sample('five_hour', at(0, 2), 30, at(0, 5)),
    ]).series;
    expect(series?.values.slice(0, 6)).toEqual([null, 60, 60, 60, 60, 0]);
    expect(series?.resets).toEqual([at(0, 5)]);
  });

  // Before the first reading nothing is known, and after now nothing has
  // happened: both are gaps, never 0.
  it('leaves the curve empty before the first reading and after now', () => {
    const [series] = read([sample('seven_day', at(0, 2), 10, at(7))], at(0, 4)).series;
    expect(series?.values.slice(0, 6)).toEqual([null, null, 10, 10, 10, null]);
    expect(series?.measuredFrom).toBe(at(0, 2));
  });

  // A reading from before the range sets where it begins while its window
  // lasts into the range.
  it('carries a window open at the range’s start in from the reading before it', () => {
    const [series] = read([sample('seven_day', at(-1), 25, at(6))]).series;
    expect(series?.values[0]).toBe(25);
    expect(series).toMatchObject({ windows: 1, measuredFrom: START });
  });

  it('draws an hour a point over a week, and coarser over longer ranges', () => {
    expect(limitBucketMs(7)).toBe(HOUR);
    expect(limitBucketMs(30)).toBe(Duration.hours(6).toMilliseconds());
    expect(limitBucketMs(90)).toBe(Duration.days(1).toMilliseconds());
  });
});
