import type { HostId, LimitPace, LimitPaceGap, LimitSeries } from '@oppenheimer/shared';
import { Duration } from '@oppenheimer/shared/time';
import { groupSeries, type PlanSample, RESET_SLACK_MS, stepOf } from './plan-share.policy';

const HOUR_MS = Duration.hours(1).toMilliseconds();
const DAY_MS = Duration.days(1).toMilliseconds();
const WEEK_MS = Duration.days(7).toMilliseconds();

/** A window filled to here or past it reached its limit. */
const FULL_PERCENT = 100;

/**
 * How wide a point of the Limits curves is: an hour over a week or less, so
 * the 5-hour window's saw-tooth shows; six hours over a month; a day beyond.
 */
export function limitBucketMs(days: number): number {
  if (days <= 7) return HOUR_MS;
  if (days <= 31) return 6 * HOUR_MS;
  return DAY_MS;
}

export interface PlanLimits {
  /** Each bucket's start, epoch milliseconds. */
  buckets: number[];
  series: LimitSeries[];
  /** One per account that reports a weekly window. */
  pace: LimitPace[];
}

interface Window {
  resetsAt: number | null;
  peak: number;
  /** Whether a reading of it was taken in the range, or it was still open when the range began. */
  live: boolean;
  /** When it first read 100% or more. */
  fullAt: number | null;
}

/**
 * The plan's windows over `[start, end)`, cut into buckets of `bucketMs`,
 * read as Analytics' plan share reads them: a reading below the window's
 * highest so far is a stale figure from an idle session, unless the window's
 * reset time moved on, which is a new window. Readings before `start` only
 * set where the range begins. `now` ends the curves and dates the pace.
 */
export function planLimits(
  readings: readonly PlanSample[],
  { start, end, now, bucketMs }: { start: number; end: number; now: number; bucketMs: number },
): PlanLimits {
  const buckets: number[] = [];
  for (let at = start; at < end; at += bucketMs) buckets.push(at);
  const series: LimitSeries[] = [];
  const pace: LimitPace[] = [];

  for (const samples of groupSeries(readings)) {
    const first = samples[0];
    if (!first) continue;
    const levels: PlanSample[] = [];
    const windows: Window[] = [];
    const resets: number[] = [];
    let level: PlanSample | undefined;
    // The latest reading of the current level: a later one at the same
    // percentage adds nothing to the curve, but it dates the pace.
    let latest: PlanSample | undefined;
    for (const after of samples) {
      const step = stepOf(level, after);
      if (step.kind === 'stale') {
        if (level && latest && sameLevel(level, after) && after.observedAt > latest.observedAt) {
          latest = after;
        }
        continue;
      }
      const inRange = after.observedAt >= start && after.observedAt < end;
      if (!level || step.reset) {
        if (level && step.reset) {
          // The old window ended at its own reset time when the agent gave one.
          const at =
            level.resetsAt !== null && level.resetsAt <= after.observedAt
              ? level.resetsAt
              : after.observedAt;
          if (at >= start && at < end) resets.push(at);
        }
        windows.push({ resetsAt: after.resetsAt, peak: 0, live: false, fullAt: null });
      }
      const current = windows[windows.length - 1] as Window;
      current.peak = Math.max(current.peak, after.usedPercent);
      if (current.fullAt === null && after.usedPercent >= FULL_PERCENT) {
        current.fullAt = after.observedAt;
      }
      if (inRange || (current.resetsAt !== null && current.resetsAt > start)) current.live = true;
      current.resetsAt = after.resetsAt ?? current.resetsAt;
      level = after;
      latest = after;
      levels.push(after);
    }
    // A window that reset after its last reading, with nothing read since.
    if (level?.resetsAt != null && level.resetsAt >= start && level.resetsAt < Math.min(end, now)) {
      resets.push(level.resetsAt);
    }
    const live = windows.filter((window) => window.live);
    const measured = levels.find(
      (one) => one.observedAt >= start || (one.resetsAt !== null && one.resetsAt > start),
    );
    series.push({
      hostId: first.hostId,
      agent: first.agent,
      window: first.window,
      values: bucketValues(levels, buckets, bucketMs, now),
      resets,
      windows: live.length,
      windowsFull: live.filter((window) => window.peak >= FULL_PERCENT).length,
      measuredFrom: measured ? Math.max(start, measured.observedAt) : null,
    });
    if (first.window === 'seven_day') {
      pace.push(paceOf(first, latest, windows[windows.length - 1] ?? null, now));
    }
  }
  series.sort(
    (a, b) =>
      a.window.localeCompare(b.window) ||
      a.agent.localeCompare(b.agent) ||
      a.hostId.localeCompare(b.hostId),
  );
  pace.sort((a, b) => a.agent.localeCompare(b.agent) || a.hostId.localeCompare(b.hostId));
  return { buckets, series, pace };
}

/** Whether `after` reads the same window at the same use as `level`. */
function sameLevel(level: PlanSample, after: PlanSample): boolean {
  if (after.usedPercent !== level.usedPercent) return false;
  if (level.resetsAt === null || after.resetsAt === null) return level.resetsAt === after.resetsAt;
  return Math.abs(after.resetsAt - level.resetsAt) <= RESET_SLACK_MS;
}

/** Each bucket's use: its highest level, or the last one carried while its window lasts. */
function bucketValues(
  levels: readonly PlanSample[],
  buckets: readonly number[],
  bucketMs: number,
  now: number,
): (number | null)[] {
  let next = 0;
  let carried: PlanSample | undefined;
  return buckets.map((bucketStart) => {
    const bucketEnd = bucketStart + bucketMs;
    let peak: number | null = null;
    while (next < levels.length && (levels[next] as PlanSample).observedAt < bucketEnd) {
      const one = levels[next] as PlanSample;
      if (one.observedAt >= bucketStart) peak = Math.max(peak ?? 0, one.usedPercent);
      carried = one;
      next += 1;
    }
    if (bucketStart > now) return null;
    if (peak !== null) return peak;
    if (!carried) return null;
    return carried.resetsAt !== null && carried.resetsAt <= bucketStart ? 0 : carried.usedPercent;
  });
}

/**
 * This week's pace, from the weekly window's last level: the use over the
 * time since the window began, carried to its reset. Read as of that reading,
 * since nothing is known after it.
 */
function paceOf(
  account: { hostId: HostId; agent: string },
  level: PlanSample | undefined,
  window: { fullAt: number | null } | null,
  now: number,
): LimitPace {
  const base = {
    hostId: account.hostId,
    agent: account.agent,
    usedPercent: level?.usedPercent ?? null,
    observedAt: level?.observedAt ?? null,
    windowStartsAt: null,
    resetsAt: level?.resetsAt ?? null,
    perDay: null,
    projectedPercent: null,
    runsOutAt: null,
  };
  const notMeasured = (gap: LimitPaceGap): LimitPace => ({ ...base, status: 'notMeasured', gap });
  if (!level) return notMeasured('noReading');
  if (level.resetsAt === null) return notMeasured('noReset');
  if (level.resetsAt <= now) return notMeasured('windowEnded');
  const windowStartsAt = level.resetsAt - WEEK_MS;
  const measured = { ...base, windowStartsAt };
  if (level.usedPercent >= FULL_PERCENT) {
    return {
      ...measured,
      status: 'ranOut',
      gap: null,
      runsOutAt: window?.fullAt ?? level.observedAt,
    };
  }
  const elapsed = level.observedAt - windowStartsAt;
  if (elapsed < HOUR_MS) return { ...measured, status: 'notMeasured', gap: 'tooEarly' };
  const perMs = level.usedPercent / elapsed;
  const projectedPercent = perMs * WEEK_MS;
  const runsOutAt = perMs > 0 ? windowStartsAt + FULL_PERCENT / perMs : null;
  const runsOut = runsOutAt !== null && runsOutAt < level.resetsAt;
  // A run-out date already behind us came from a reading too old to say
  // where the week stands now: nothing reported it at 100%.
  if (runsOut && runsOutAt <= now) return { ...measured, status: 'notMeasured', gap: 'stale' };
  return {
    ...measured,
    status: runsOut ? 'runsOut' : 'doesNotRunOut',
    gap: null,
    perDay: perMs * DAY_MS,
    projectedPercent,
    runsOutAt: runsOut ? runsOutAt : null,
  };
}
