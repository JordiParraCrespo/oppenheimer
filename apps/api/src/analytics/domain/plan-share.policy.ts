import type { HostId, SessionId } from '@oppenheimer/shared';
import type { PlanLimitWindow } from '@oppenheimer/shared/protocol';
import { Duration } from '@oppenheimer/shared/time';

/** One reading of a plan window on one host for one agent, as the meter stored it. */
export interface PlanSample {
  hostId: HostId;
  agent: string;
  window: PlanLimitWindow;
  /** Epoch milliseconds. */
  observedAt: number;
  usedPercent: number;
  /** When the window the reading is of resets, epoch milliseconds; null when the agent did not say. */
  resetsAt: number | null;
}

/** What one session spent on one host and agent in one hour, the weight its share is split by. */
export interface HourlyWork {
  sessionId: SessionId;
  hostId: HostId;
  agent: string;
  /** Epoch milliseconds, on the hour. */
  hourStart: number;
  /** At API prices, as a float: a weight, never shown. Null when none of its models has a price. */
  costWeight: number | null;
  tokens: number;
}

/** A session's share of each window, in percentage points of the window. */
export interface PlanShare {
  fiveHour: number;
  sevenDay: number;
}

const HOUR_MS = Duration.hours(1).toMilliseconds();
/** How far two readings of one window may disagree on its reset time and still be one window. */
export const RESET_SLACK_MS = Duration.minutes(5).toMilliseconds();
const WINDOW_KEY: Record<PlanLimitWindow, keyof PlanShare> = {
  five_hour: 'fiveHour',
  seven_day: 'sevenDay',
};

/**
 * Each session's share of the plan's windows over `[from, to)`.
 *
 * A window is the account's, not a session's, and an account is a host and an
 * agent until accounts exist. For each, the readings of a window are taken in
 * order: a rise above the highest reading of the window so far is that much of
 * the window spent. Every session on the account writes readings, and an idle
 * one can write a lower, stale figure, so a drop is a reset only when the
 * window's reset time moved on (or, for an agent that gives none, any drop);
 * after a reset the later reading is all spent since. A rise
 * belongs to the hour its later reading was taken in, and is split among the
 * sessions on that account that worked in that hour, by their cost at API
 * prices (by tokens when nothing in the hour has a price). The status line can
 * report a rise just after the hour its tokens were spent in, so an hour with
 * no work hands its rise to the hour before; a rise with work in neither is
 * nobody's and is left out. The readings before `from` only set where the
 * first rise starts.
 */
export function planShares(
  samples: readonly PlanSample[],
  work: readonly HourlyWork[],
  from: number,
  to: number,
): Map<string, PlanShare> {
  const shares = new Map<string, PlanShare>();
  const workByHour = new Map<string, HourlyWork[]>();
  for (const row of work) {
    const key = hourKey(row.hostId, row.agent, row.hourStart);
    const rows = workByHour.get(key);
    if (rows) rows.push(row);
    else workByHour.set(key, [row]);
  }

  for (const series of groupSeries(samples)) {
    let level: PlanSample | undefined;
    for (const after of series) {
      const step = stepOf(level, after);
      if (step.kind === 'stale') continue;
      level = after;
      if (!step.counted || after.observedAt < from || after.observedAt >= to) continue;
      const rise = step.rise;
      if (rise <= 0) continue;
      const hour = Math.floor(after.observedAt / HOUR_MS) * HOUR_MS;
      const rows =
        workByHour.get(hourKey(after.hostId, after.agent, hour)) ??
        workByHour.get(hourKey(after.hostId, after.agent, hour - HOUR_MS));
      if (!rows) continue;
      split(shares, rows, rise, WINDOW_KEY[after.window]);
    }
  }
  return shares;
}

export type PlanStep =
  | { kind: 'stale' }
  | { kind: 'level'; counted: boolean; rise: number; reset: boolean };

/**
 * What a reading says against the highest of its window so far: a new window
 * (a reset), a rise within it, or a stale figure from a session that last read
 * the window earlier, which moves nothing.
 */
export function stepOf(level: PlanSample | undefined, after: PlanSample): PlanStep {
  if (!level) return { kind: 'level', counted: false, rise: 0, reset: false };
  if (level.resetsAt !== null && after.resetsAt !== null) {
    if (after.resetsAt > level.resetsAt + RESET_SLACK_MS) {
      return { kind: 'level', counted: true, rise: after.usedPercent, reset: true };
    }
    if (after.resetsAt < level.resetsAt - RESET_SLACK_MS) return { kind: 'stale' };
    return after.usedPercent > level.usedPercent
      ? {
          kind: 'level',
          counted: true,
          rise: after.usedPercent - level.usedPercent,
          reset: false,
        }
      : { kind: 'stale' };
  }
  return after.usedPercent < level.usedPercent
    ? { kind: 'level', counted: true, rise: after.usedPercent, reset: true }
    : {
        kind: 'level',
        counted: true,
        rise: after.usedPercent - level.usedPercent,
        reset: false,
      };
}

function split(
  shares: Map<string, PlanShare>,
  rows: readonly HourlyWork[],
  rise: number,
  key: keyof PlanShare,
): void {
  const priced = rows.some((row) => (row.costWeight ?? 0) > 0);
  const weightOf = (row: HourlyWork) => (priced ? (row.costWeight ?? 0) : row.tokens);
  const total = rows.reduce((sum, row) => sum + weightOf(row), 0);
  for (const row of rows) {
    const part = total > 0 ? (rise * weightOf(row)) / total : rise / rows.length;
    if (part === 0) continue;
    const share = shares.get(row.sessionId) ?? { fiveHour: 0, sevenDay: 0 };
    share[key] += part;
    shares.set(row.sessionId, share);
  }
}

/** The readings of each account's window, oldest first. */
export function groupSeries(samples: readonly PlanSample[]): PlanSample[][] {
  const series = new Map<string, PlanSample[]>();
  for (const sample of samples) {
    const key = `${sample.hostId}\u0000${sample.agent}\u0000${sample.window}`;
    const list = series.get(key);
    if (list) list.push(sample);
    else series.set(key, [sample]);
  }
  return [...series.values()].map((list) => list.sort((a, b) => a.observedAt - b.observedAt));
}

function hourKey(hostId: HostId, agent: string, hourStart: number): string {
  return `${hostId}\u0000${agent}\u0000${hourStart}`;
}
