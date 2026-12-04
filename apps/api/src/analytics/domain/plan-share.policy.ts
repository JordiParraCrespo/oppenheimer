import type { PlanLimitWindow } from '@oppenheimer/shared/protocol';

/** One reading of a plan window on one host for one agent, as the meter stored it. */
export interface PlanSample {
  hostId: string;
  agent: string;
  window: PlanLimitWindow;
  /** Epoch milliseconds. */
  observedAt: number;
  usedPercent: number;
}

/** What one session spent on one host and agent in one hour, the weight its share is split by. */
export interface HourlyWork {
  sessionId: string;
  hostId: string;
  agent: string;
  /** Epoch milliseconds, on the hour. */
  hourStart: number;
  /** At API prices; null when none of its models has a price. */
  costUsd: number | null;
  tokens: number;
}

/** A session's share of each window, in percentage points of the window. */
export interface PlanShare {
  fiveHour: number;
  sevenDay: number;
}

const HOUR_MS = 3_600_000;
const WINDOW_KEY: Record<PlanLimitWindow, keyof PlanShare> = {
  five_hour: 'fiveHour',
  seven_day: 'sevenDay',
};

/**
 * Each session's share of the plan's windows over `[from, to)`.
 *
 * A window is the account's, not a session's, and an account is a host and an
 * agent until accounts exist. For each, the readings of a window are taken in
 * order: a rise between two readings is that much of the window spent, and a
 * drop is a reset, after which the later reading is all spent since. A rise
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
    workByHour.set(key, [...(workByHour.get(key) ?? []), row]);
  }

  for (const series of groupSeries(samples)) {
    for (let i = 1; i < series.length; i++) {
      const before = series[i - 1] as PlanSample;
      const after = series[i] as PlanSample;
      if (after.observedAt < from || after.observedAt >= to) continue;
      const rise =
        after.usedPercent < before.usedPercent
          ? after.usedPercent
          : after.usedPercent - before.usedPercent;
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

function split(
  shares: Map<string, PlanShare>,
  rows: readonly HourlyWork[],
  rise: number,
  key: keyof PlanShare,
): void {
  const priced = rows.some((row) => (row.costUsd ?? 0) > 0);
  const weightOf = (row: HourlyWork) => (priced ? (row.costUsd ?? 0) : row.tokens);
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
function groupSeries(samples: readonly PlanSample[]): PlanSample[][] {
  const series = new Map<string, PlanSample[]>();
  for (const sample of samples) {
    const key = `${sample.hostId}\u0000${sample.agent}\u0000${sample.window}`;
    series.set(key, [...(series.get(key) ?? []), sample]);
  }
  return [...series.values()].map((list) => list.sort((a, b) => a.observedAt - b.observedAt));
}

function hourKey(hostId: string, agent: string, hourStart: number): string {
  return `${hostId}\u0000${agent}\u0000${hourStart}`;
}
