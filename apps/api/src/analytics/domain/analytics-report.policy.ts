import { mcpServerOf } from '@oppenheimer/shared';
import { costOf } from '@oppenheimer/shared/pricing';
import type { PlanLimitWindow } from '@oppenheimer/shared/protocol';
import { type HourlyWork, planShares } from './plan-share.policy';

/** The session a measured row is about. */
interface Measured {
  sessionId: string;
  projectId: string;
  hostId: string | null;
  agent: string;
}

export interface AttentionDay extends Measured {
  day: string;
  openSeconds: number;
  attendedSeconds: number;
}

export interface TokenHour extends Measured {
  hourStart: number;
  day: string;
  /** The clock hour it starts in, 0 to 23, in the range's zone. */
  hourOfDay: number;
  model: string;
  messages: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface ToolTotal extends Measured {
  tool: string;
  calls: number;
  errors: number | null;
}

export interface PlanReading {
  hostId: string;
  agent: string;
  window: PlanLimitWindow;
  observedAt: number;
  usedPercent: number;
  resetsAt: number | null;
}

/** What one range's reads answered. */
export interface AnalyticsSources {
  attention: readonly AttentionDay[];
  tokens: readonly TokenHour[];
  tools: readonly ToolTotal[];
  readings: readonly PlanReading[];
  /** Epoch milliseconds: the range's first instant, and the one after its last. */
  start: number;
  end: number;
}

/** The figures every row of the report carries. */
export interface AnalyticsTotals {
  attendedSeconds: number;
  openSeconds: number;
  /** Input and output, the way Plan's Stats counts tokens; cache traffic is per model. */
  tokens: number;
  /** At API prices; null when there were tokens and none of them had a price. */
  costUsd: number | null;
  /** Input and output of models the price table has no row for. */
  unpricedTokens: number;
  /** Percentage points of the plan's windows; null when no account behind the row reports them. */
  fiveHourPercent: number | null;
  sevenDayPercent: number | null;
  toolCalls: number;
}

export interface AnalyticsModel {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  tokens: number;
  tokensByDay: number[];
  messages: number;
  sessions: number;
  costUsd: number | null;
}

export interface AnalyticsTool {
  tool: string;
  /** The MCP server an `mcp__server__tool` belongs to; null for the agent's own tools. */
  server: string | null;
  calls: number;
  errors: number | null;
}

export interface AnalyticsSessionRow extends AnalyticsTotals {
  sessionId: string;
  projectId: string;
}

/** One range, measured: the totals, by day, by model and tool, and per session. */
export interface AnalyticsPeriod {
  totals: AnalyticsTotals;
  openByDay: number[];
  attendedByDay: number[];
  tokensByDay: number[];
  costByDay: number[];
  /** The agents' messages by the clock hour they were written in, 0 to 23, in the range's zone. */
  messagesByHour: number[];
  models: AnalyticsModel[];
  tools: AnalyticsTool[];
  unpricedModels: string[];
  /** Every session that counted, most attended first, then most expensive. */
  sessions: AnalyticsSessionRow[];
}

const tokensOf = (row: { inputTokens: number; outputTokens: number }) =>
  row.inputTokens + row.outputTokens;

/**
 * One range of a workspace, measured for a person, as the screen reads it.
 *
 * The plan's share is split over every session on each account before
 * `projectId` narrows the rows, so a project's share is its part of what the
 * account spent, not all of it. Days are the `days` given, in order; a row
 * on a day outside them (an hour across the range's edge in a zone off the
 * hour) counts in the totals and in no day.
 */
export function analyticsPeriod(
  sources: AnalyticsSources,
  days: readonly string[],
  projectId: string | null,
): AnalyticsPeriod {
  const dayIndex = new Map(days.map((day, i) => [day, i]));
  const zeros = () => days.map(() => 0);
  const inProject = (row: Measured) => projectId === null || row.projectId === projectId;

  const priced = sources.tokens.map((row) => ({
    row,
    cost: costOf({ model: row.model, tokens: row }),
  }));
  const shares = planShares(sources.readings, hourlyWork(priced), sources.start, sources.end);
  const reporting = (window: PlanLimitWindow) =>
    new Set(
      sources.readings.filter((r) => r.window === window).map((r) => accountKey(r.hostId, r.agent)),
    );
  const reportsFiveHour = reporting('five_hour');
  const reportsSevenDay = reporting('seven_day');

  const sessions = new Map<
    string,
    AnalyticsSessionRow & { accounts: Set<string>; priced: boolean }
  >();
  const sessionOf = (row: Measured) => {
    let found = sessions.get(row.sessionId);
    if (!found) {
      found = {
        sessionId: row.sessionId,
        projectId: row.projectId,
        ...emptyTotals(),
        accounts: new Set(),
        priced: false,
      };
      sessions.set(row.sessionId, found);
    }
    if (row.hostId) found.accounts.add(accountKey(row.hostId, row.agent));
    return found;
  };

  const openByDay = zeros();
  const attendedByDay = zeros();
  for (const row of sources.attention.filter(inProject)) {
    const session = sessionOf(row);
    session.openSeconds += row.openSeconds;
    session.attendedSeconds += row.attendedSeconds;
    const i = dayIndex.get(row.day);
    if (i === undefined) continue;
    openByDay[i] = (openByDay[i] ?? 0) + row.openSeconds;
    attendedByDay[i] = (attendedByDay[i] ?? 0) + row.attendedSeconds;
  }

  const tokensByDay = zeros();
  const costByDay = zeros();
  const messagesByHour = Array.from({ length: 24 }, () => 0);
  const models = new Map<string, AnalyticsModel & { sessionIds: Set<string>; priced: boolean }>();
  const unpriced = new Set<string>();
  for (const { row, cost } of priced.filter(({ row }) => inProject(row))) {
    const session = sessionOf(row);
    const tokens = tokensOf(row);
    session.tokens += tokens;
    if (cost === null) {
      session.unpricedTokens += tokens;
      if (tokens > 0) unpriced.add(row.model);
    } else {
      session.costUsd = (session.costUsd ?? 0) + cost;
      session.priced = true;
    }
    const model = models.get(row.model) ?? {
      model: row.model,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      tokens: 0,
      tokensByDay: zeros(),
      messages: 0,
      sessions: 0,
      costUsd: null,
      sessionIds: new Set<string>(),
      priced: false,
    };
    model.inputTokens += row.inputTokens;
    model.outputTokens += row.outputTokens;
    model.cacheReadTokens += row.cacheReadTokens;
    model.cacheWriteTokens += row.cacheWriteTokens;
    model.tokens += tokens;
    model.messages += row.messages;
    model.sessionIds.add(row.sessionId);
    if (cost !== null) model.costUsd = (model.costUsd ?? 0) + cost;
    models.set(row.model, model);
    const i = dayIndex.get(row.day);
    if (i === undefined) continue;
    tokensByDay[i] = (tokensByDay[i] ?? 0) + tokens;
    model.tokensByDay[i] = (model.tokensByDay[i] ?? 0) + tokens;
    costByDay[i] = (costByDay[i] ?? 0) + (cost ?? 0);
    messagesByHour[row.hourOfDay] = (messagesByHour[row.hourOfDay] ?? 0) + row.messages;
  }

  const tools = new Map<string, AnalyticsTool>();
  for (const row of sources.tools.filter(inProject)) {
    sessionOf(row).toolCalls += row.calls;
    const tool = tools.get(row.tool) ?? {
      tool: row.tool,
      server: mcpServerOf(row.tool),
      calls: 0,
      errors: null,
    };
    tool.calls += row.calls;
    if (row.errors !== null) tool.errors = (tool.errors ?? 0) + row.errors;
    tools.set(row.tool, tool);
  }

  const rows = [...sessions.values()].map(({ accounts, priced: anyPriced, ...session }) => {
    const share = shares.get(session.sessionId);
    const reports = (accountsReporting: Set<string>) =>
      [...accounts].some((account) => accountsReporting.has(account));
    return {
      ...session,
      costUsd: anyPriced ? session.costUsd : session.tokens > 0 ? null : 0,
      fiveHourPercent: reports(reportsFiveHour) ? (share?.fiveHour ?? 0) : null,
      sevenDayPercent: reports(reportsSevenDay) ? (share?.sevenDay ?? 0) : null,
    };
  });
  rows.sort(
    (a, b) =>
      b.attendedSeconds - a.attendedSeconds ||
      (b.costUsd ?? 0) - (a.costUsd ?? 0) ||
      a.sessionId.localeCompare(b.sessionId),
  );

  return {
    totals: sumTotals(rows),
    openByDay,
    attendedByDay,
    tokensByDay,
    costByDay,
    messagesByHour,
    models: [...models.values()]
      .map(({ sessionIds, priced: _priced, ...model }) => ({ ...model, sessions: sessionIds.size }))
      .sort((a, b) => b.tokens - a.tokens || a.model.localeCompare(b.model)),
    tools: [...tools.values()].sort((a, b) => b.calls - a.calls || a.tool.localeCompare(b.tool)),
    unpricedModels: [...unpriced].sort(),
    sessions: rows,
  };
}

/**
 * The totals of a set of rows: each figure summed, a share null only if every
 * row's is, a cost null when there were tokens and none of them had a price.
 */
export function sumTotals(rows: readonly AnalyticsTotals[]): AnalyticsTotals {
  const totals = emptyTotals();
  const nullable = (pick: (row: AnalyticsTotals) => number | null) => {
    const known = rows.map(pick).filter((value): value is number => value !== null);
    return known.length === 0 ? null : known.reduce((sum, value) => sum + value, 0);
  };
  for (const row of rows) {
    totals.attendedSeconds += row.attendedSeconds;
    totals.openSeconds += row.openSeconds;
    totals.tokens += row.tokens;
    totals.unpricedTokens += row.unpricedTokens;
    totals.toolCalls += row.toolCalls;
  }
  // A row with no tokens costs 0 and prices nothing: tokens with no price
  // anywhere make the total null, not the zero of a row that spent none.
  const anyPriced = rows.some((row) => row.costUsd !== null && row.tokens > 0);
  const anyUnpriced = rows.some((row) => row.costUsd === null);
  totals.costUsd = anyUnpriced && !anyPriced ? null : (nullable((row) => row.costUsd) ?? 0);
  totals.fiveHourPercent = nullable((row) => row.fiveHourPercent);
  totals.sevenDayPercent = nullable((row) => row.sevenDayPercent);
  return totals;
}

/**
 * Session rows rolled up by what holds them (a project, a task): each group's
 * totals and how many sessions it counts. A session in two groups counts in
 * both, so groups are not summed into a total.
 */
export function rollUp(
  rows: readonly AnalyticsSessionRow[],
  groupsOf: (row: AnalyticsSessionRow) => readonly string[],
): Map<string, AnalyticsTotals & { sessions: number }> {
  const members = new Map<string, AnalyticsSessionRow[]>();
  for (const row of rows) {
    for (const group of new Set(groupsOf(row))) {
      members.set(group, [...(members.get(group) ?? []), row]);
    }
  }
  return new Map(
    [...members].map(([group, list]) => [group, { ...sumTotals(list), sessions: list.length }]),
  );
}

function emptyTotals(): AnalyticsTotals {
  return {
    attendedSeconds: 0,
    openSeconds: 0,
    tokens: 0,
    costUsd: 0,
    unpricedTokens: 0,
    fiveHourPercent: null,
    sevenDayPercent: null,
    toolCalls: 0,
  };
}

/** Each session's cost and tokens per hour on its account, what the plan's share is split by. */
function hourlyWork(priced: readonly { row: TokenHour; cost: number | null }[]): HourlyWork[] {
  const work = new Map<string, HourlyWork>();
  for (const { row, cost } of priced) {
    if (!row.hostId) continue;
    const key = `${row.sessionId}\u0000${row.hourStart}`;
    const found = work.get(key) ?? {
      sessionId: row.sessionId,
      hostId: row.hostId,
      agent: row.agent,
      hourStart: row.hourStart,
      costUsd: null,
      tokens: 0,
    };
    found.tokens += tokensOf(row);
    if (cost !== null) found.costUsd = (found.costUsd ?? 0) + cost;
    work.set(key, found);
  }
  return [...work.values()];
}

function accountKey(hostId: string, agent: string): string {
  return `${hostId}\u0000${agent}`;
}
