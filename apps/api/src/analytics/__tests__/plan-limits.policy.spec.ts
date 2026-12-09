import { describe, expect, it } from 'vitest';
import { limitBucketMs, planLimits } from '../domain/plan-limits.policy';
import type { PlanSample } from '../domain/plan-share.policy';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = Date.parse('2026-12-01T00:00:00Z');

const sample = (
  window: PlanSample['window'],
  observedAt: number,
  usedPercent: number,
  resetsAt: number | null,
): PlanSample => ({
  hostId: 'host-a',
  agent: 'claude-code',
  window,
  observedAt,
  usedPercent,
  resetsAt,
});

/** A week's range, read at `now`, hour by hour. */
const read = (readings: PlanSample[], now = START + 3 * DAY) =>
  planLimits(readings, { start: START, end: START + 7 * DAY, now, bucketMs: HOUR });

describe('planLimits, this week’s pace', () => {
  // The weekly window began on Dec 1 and resets on Dec 8; 40% two days in is
  // 20 points a day, full on Dec 6. Regression: a pace from the range's start
  // rather than the window's would date the run-out by the range picked.
  it('dates the day the week runs out at the pace since the window began', () => {
    const [pace] = read([sample('seven_day', START + 2 * DAY, 40, START + 7 * DAY)]).pace;
    expect(pace).toMatchObject({ status: 'runsOut', gap: null, usedPercent: 40 });
    expect(pace?.perDay).toBeCloseTo(20);
    expect(pace?.runsOutAt).toBe(START + 5 * DAY);
  });

  // 20% in two days is 70% by the reset: it lasts the week, and no date is
  // given, since a date past the reset would read as a warning.
  it('says a week that lasts at this pace does not run out', () => {
    const [pace] = read([sample('seven_day', START + 2 * DAY, 20, START + 7 * DAY)]).pace;
    expect(pace).toMatchObject({ status: 'doesNotRunOut', runsOutAt: null });
    expect(pace?.projectedPercent).toBeCloseTo(70);
  });

  // 40% on Dec 3 projects a run-out on Dec 6; read on Dec 7 with nothing
  // since, that date is behind us and the week was never seen full.
  // Regression: the tab forecast a run-out that had already passed.
  it('reads no pace when the run-out date it would give has already passed', () => {
    const [pace] = read(
      [sample('seven_day', START + 2 * DAY, 40, START + 7 * DAY)],
      START + 6 * DAY,
    ).pace;
    expect(pace).toMatchObject({ status: 'notMeasured', gap: 'stale', runsOutAt: null });
  });

  // 40% on Dec 3 and still 40% on Dec 7: the week slowed to about 6.7
  // points a day and lasts. Regression: the later reading at the same level
  // was dropped as stale, so the pace kept Dec 3's date and read as stale.
  it('paces from the latest reading when the level has not moved', () => {
    const [pace] = read(
      [
        sample('seven_day', START + 2 * DAY, 40, START + 7 * DAY),
        sample('seven_day', START + 6 * DAY, 40, START + 7 * DAY),
      ],
      START + 6 * DAY + HOUR,
    ).pace;
    expect(pace).toMatchObject({ status: 'doesNotRunOut', observedAt: START + 6 * DAY });
    expect(pace?.perDay).toBeCloseTo(40 / 6);
  });

  it('dates a week already full by the reading that first said so', () => {
    const [pace] = read([
      sample('seven_day', START + 2 * DAY, 90, START + 7 * DAY),
      sample('seven_day', START + 2 * DAY + 5 * HOUR, 100, START + 7 * DAY),
    ]).pace;
    expect(pace).toMatchObject({ status: 'ranOut', runsOutAt: START + 2 * DAY + 5 * HOUR });
  });

  // Not measured is not zero: an agent that gives no reset time, or a week
  // that reset after its last reading, has no pace to draw. Regression: a
  // window that ended read as 0% used and "does not run out".
  it('reads no pace without a reset time, or once the window has ended unread', () => {
    expect(read([sample('seven_day', START + DAY, 30, null)]).pace[0]).toMatchObject({
      status: 'notMeasured',
      gap: 'noReset',
    });
    const ended = read([sample('seven_day', START + DAY, 30, START + 2 * DAY)], START + 3 * DAY);
    expect(ended.pace[0]).toMatchObject({ status: 'notMeasured', gap: 'windowEnded' });
  });

  it('reads no pace for an account that reports only the 5-hour window', () => {
    expect(read([sample('five_hour', START + HOUR, 30, START + 5 * HOUR)]).pace).toEqual([]);
  });
});

describe('planLimits, the windows over the range', () => {
  // Two 5-hour windows, the first filled: one of two reached its limit, and
  // its reset is marked where it reset, not where the next reading came.
  it('counts the windows that reached 100% and marks each reset', () => {
    const [series] = read([
      sample('five_hour', START + HOUR, 60, START + 5 * HOUR),
      sample('five_hour', START + 3 * HOUR, 100, START + 5 * HOUR),
      sample('five_hour', START + 7 * HOUR, 20, START + 10 * HOUR),
    ]).series;
    expect(series).toMatchObject({ windows: 2, windowsFull: 1 });
    expect(series?.resets).toEqual([START + 5 * HOUR, START + 10 * HOUR]);
  });

  // An idle session can write a lower, stale figure of the same window.
  // Regression: drawing it dropped the curve as if the window had reset.
  it('keeps the curve at the window’s highest through a stale lower reading', () => {
    const [series] = read([
      sample('five_hour', START + HOUR, 60, START + 5 * HOUR),
      sample('five_hour', START + 2 * HOUR, 30, START + 5 * HOUR),
    ]).series;
    expect(series?.values.slice(0, 6)).toEqual([null, 60, 60, 60, 60, 0]);
    expect(series?.resets).toEqual([START + 5 * HOUR]);
  });

  // Before the first reading nothing is known, and after now nothing has
  // happened: both are gaps, never 0.
  it('leaves the curve empty before the first reading and after now', () => {
    const [series] = read(
      [sample('seven_day', START + 2 * HOUR, 10, START + 7 * DAY)],
      START + 4 * HOUR,
    ).series;
    expect(series?.values.slice(0, 6)).toEqual([null, null, 10, 10, 10, null]);
    expect(series?.measuredFrom).toBe(START + 2 * HOUR);
  });

  // A reading from before the range sets where it begins while its window
  // lasts into the range.
  it('carries a window open at the range’s start in from the reading before it', () => {
    const [series] = read([sample('seven_day', START - DAY, 25, START + 6 * DAY)]).series;
    expect(series?.values[0]).toBe(25);
    expect(series).toMatchObject({ windows: 1, measuredFrom: START });
  });

  it('draws an hour a point over a week, and coarser over longer ranges', () => {
    expect(limitBucketMs(7)).toBe(HOUR);
    expect(limitBucketMs(30)).toBe(6 * HOUR);
    expect(limitBucketMs(90)).toBe(DAY);
  });
});
