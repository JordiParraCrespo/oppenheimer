import { mcpServerOf } from '@oppenheimer/shared';
import { costOf, type TokenCounts } from '@oppenheimer/shared/pricing';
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

/**
 * One hour of one bot's spend on one model, from the bots' ledger. Its input
 * is fresh input, cache reads and writes apart, as a session's is.
 */
export interface BotSpendHour {
  botId: string;
  day: string;
  model: string;
  /** The turns' assistant messages in the chat: not a session's model responses. */
  messages: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** The bots' calls of one tool over the range; a bot's tools are its own, bare. */
export interface BotToolCount {
  tool: string;
  calls: number;
  errors: number;
}

/** What the bots' ledger answered for a range. */
export interface BotSources {
  usage: readonly BotSpendHour[];
  tools: readonly BotToolCount[];
}

/** What one range's reads answered. */
export interface AnalyticsSources {
  attention: readonly AttentionDay[];
  tokens: readonly TokenHour[];
  tools: readonly ToolTotal[];
  readings: readonly PlanReading[];
  /** The bots' spend; null when they are left out, as they are from a project's read. */
  bots: BotSources | null;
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

/** One source's part of a model's work. */
export interface AnalyticsModelSource {
  tokens: number;
  costUsd: number | null;
  /** A session's model responses, or a bot's assistant messages in its chat. */
  messages: number;
}

export interface AnalyticsModel {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  tokens: number;
  tokensByDay: number[];
  /** Priced tokens only, per day. */
  costByDay: number[];
  /** Cache reads as a share of all input per day, 0 to 1; null on a day with no input. */
  cacheHitByDay: (number | null)[];
  /** The sessions' model responses; the bots' messages are in `sources.bots`, never summed in. */
  messages: number;
  sessions: number;
  /** The session agents that ran it. */
  agents: string[];
  /** Bots that ran it. */
  bots: number;
  costUsd: number | null;
  sources: { sessions: AnalyticsModelSource; bots: AnalyticsModelSource };
}

/**
 * One source's spend over the range: tokens in the sessions' convention (fresh
 * input, cache reads and writes apart), its cost, its messages and tool calls.
 */
export interface AnalyticsSourceFigures {
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number | null;
  unpricedTokens: number;
  messages: number;
  toolCalls: number;
  tokensByDay: number[];
  costByDay: number[];
}

export interface AnalyticsTool {
  /** Whose tool: an agent's in a session, or a bot's own. */
  source: AnalyticsSourceName;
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

export type AnalyticsSourceName = 'sessions' | 'bots';

/** One range, measured: the totals, by day, by model and tool, and per session. */
export interface AnalyticsPeriod {
  /** Sessions and bots together; time and the plan's share are the sessions' alone. */
  totals: AnalyticsTotals;
  /** The spend split by where it came from; `bots` null when they were left out. */
  bySource: { sessions: AnalyticsSourceFigures; bots: AnalyticsSourceFigures | null };
  openByDay: number[];
  attendedByDay: number[];
  tokensByDay: number[];
  costByDay: number[];
  /** The sessions' messages by the clock hour they were written in, 0 to 23, in the range's zone. */
  messagesByHour: number[];
  models: AnalyticsModel[];
  tools: AnalyticsTool[];
  unpricedModels: string[];
  /** Every session that counted, most attended first, then most expensive; bots are in none. */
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
  input: AnalyticsSources,
  days: readonly string[],
  projectId: string | null,
): AnalyticsPeriod {
  const dayIndex = new Map(days.map((day, i) => [day, i]));
  const zeros = () => days.map(() => 0);
  const inProject = (row: Measured) => projectId === null || row.projectId === projectId;

  const priced = input.tokens.map((row) => ({
    row,
    cost: costOf({ model: row.model, tokens: row }),
  }));
  const shares = planShares(input.readings, hourlyWork(priced), input.start, input.end);
  const reporting = (window: PlanLimitWindow) =>
    new Set(
      input.readings.filter((r) => r.window === window).map((r) => accountKey(r.hostId, r.agent)),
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
  for (const row of input.attention.filter(inProject)) {
    const session = sessionOf(row);
    session.openSeconds += row.openSeconds;
    session.attendedSeconds += row.attendedSeconds;
    const i = dayIndex.get(row.day);
    if (i === undefined) continue;
    openByDay[i] = (openByDay[i] ?? 0) + row.openSeconds;
    attendedByDay[i] = (attendedByDay[i] ?? 0) + row.attendedSeconds;
  }

  const split = { sessions: emptySource(days.length), bots: emptySource(days.length) };
  const messagesByHour = Array.from({ length: 24 }, () => 0);
  const models = new Map<string, ModelAccumulator>();
  const unpriced = new Set<string>();
  const modelOf = (name: string) => {
    let model = models.get(name);
    if (!model) {
      model = emptyModel(name, days.length);
      models.set(name, model);
    }
    return model;
  };
  /** One row of spend, a session's or a bot's, into its source, its model and its day. */
  const spend = (
    source: AnalyticsSourceName,
    row: { model: string; day: string; messages: number } & TokenCounts,
    cost: number | null,
  ) => {
    const tokens = tokensOf(row);
    const figures = split[source];
    addTokens(figures, row);
    figures.tokens += tokens;
    figures.messages += row.messages;
    const model = modelOf(row.model);
    addTokens(model, row);
    model.tokens += tokens;
    const part = model.sources[source];
    part.tokens += tokens;
    part.messages += row.messages;
    if (cost === null) {
      figures.unpricedTokens += tokens;
      if (tokens > 0) unpriced.add(row.model);
    } else {
      figures.priced = true;
      figures.costUsd = (figures.costUsd ?? 0) + cost;
      model.costUsd = (model.costUsd ?? 0) + cost;
      part.costUsd = (part.costUsd ?? 0) + cost;
    }
    const i = dayIndex.get(row.day);
    if (i === undefined) return;
    add(figures.tokensByDay, i, tokens);
    add(figures.costByDay, i, cost ?? 0);
    add(model.tokensByDay, i, tokens);
    add(model.costByDay, i, cost ?? 0);
    add(model.inputByDay, i, row.inputTokens + row.cacheReadTokens + row.cacheWriteTokens);
    add(model.cacheReadByDay, i, row.cacheReadTokens);
  };

  for (const { row, cost } of priced.filter(({ row }) => inProject(row))) {
    const session = sessionOf(row);
    const tokens = tokensOf(row);
    session.tokens += tokens;
    if (cost === null) {
      session.unpricedTokens += tokens;
    } else {
      session.costUsd = (session.costUsd ?? 0) + cost;
      session.priced = true;
    }
    spend('sessions', row, cost);
    const model = modelOf(row.model);
    model.messages += row.messages;
    model.sessionIds.add(row.sessionId);
    model.agents.add(row.agent);
    if (dayIndex.has(row.day)) {
      messagesByHour[row.hourOfDay] = (messagesByHour[row.hourOfDay] ?? 0) + row.messages;
    }
  }
  for (const row of input.bots?.usage ?? []) {
    spend('bots', row, costOf({ model: row.model, tokens: row }));
    modelOf(row.model).botIds.add(row.botId);
  }

  const tools = new Map<string, AnalyticsTool>();
  const toolOf = (source: AnalyticsSourceName, name: string, server: string | null) => {
    const key = `${source}\u0000${name}`;
    let tool = tools.get(key);
    if (!tool) {
      tool = { source, tool: name, server, calls: 0, errors: null };
      tools.set(key, tool);
    }
    return tool;
  };
  for (const row of input.tools.filter(inProject)) {
    sessionOf(row).toolCalls += row.calls;
    split.sessions.toolCalls += row.calls;
    const tool = toolOf('sessions', row.tool, mcpServerOf(row.tool));
    tool.calls += row.calls;
    if (row.errors !== null) tool.errors = (tool.errors ?? 0) + row.errors;
  }
  // A bot's tools are its own and recorded bare, so they belong to no MCP server.
  for (const row of input.bots?.tools ?? []) {
    split.bots.toolCalls += row.calls;
    const tool = toolOf('bots', row.tool, null);
    tool.calls += row.calls;
    tool.errors = (tool.errors ?? 0) + row.errors;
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

  const bots = input.bots ? toFigures(split.bots) : null;
  const sessionFigures = toFigures(split.sessions);
  return {
    totals: sumTotals(bots ? [...rows, botTotals(bots)] : rows),
    bySource: { sessions: sessionFigures, bots },
    openByDay,
    attendedByDay,
    tokensByDay: days.map(
      (_, i) => (sessionFigures.tokensByDay[i] ?? 0) + (bots?.tokensByDay[i] ?? 0),
    ),
    costByDay: days.map((_, i) => (sessionFigures.costByDay[i] ?? 0) + (bots?.costByDay[i] ?? 0)),
    messagesByHour,
    models: [...models.values()]
      .map(toModel)
      .sort((a, b) => b.tokens - a.tokens || a.model.localeCompare(b.model)),
    tools: [...tools.values()].sort(
      (a, b) =>
        b.calls - a.calls || a.tool.localeCompare(b.tool) || a.source.localeCompare(b.source),
    ),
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

/** The tasks holding each session, from the task links read for them. */
export function taskIdsBySession(
  holders: readonly { sessionId: string; taskId: string }[],
): Map<string, string[]> {
  const taskIdsOf = new Map<string, string[]>();
  for (const holder of holders) {
    taskIdsOf.set(holder.sessionId, [...(taskIdsOf.get(holder.sessionId) ?? []), holder.taskId]);
  }
  return taskIdsOf;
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

type SourceAccumulator = AnalyticsSourceFigures & { priced: boolean };

interface ModelAccumulator
  extends Omit<AnalyticsModel, 'sessions' | 'agents' | 'bots' | 'cacheHitByDay'> {
  inputByDay: number[];
  cacheReadByDay: number[];
  sessionIds: Set<string>;
  botIds: Set<string>;
  agents: Set<string>;
}

function emptySource(days: number): SourceAccumulator {
  return {
    tokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: null,
    unpricedTokens: 0,
    messages: 0,
    toolCalls: 0,
    tokensByDay: Array.from({ length: days }, () => 0),
    costByDay: Array.from({ length: days }, () => 0),
    priced: false,
  };
}

function emptyModel(model: string, days: number): ModelAccumulator {
  const zeros = () => Array.from({ length: days }, () => 0);
  const part = (): AnalyticsModelSource => ({ tokens: 0, costUsd: null, messages: 0 });
  return {
    model,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    tokens: 0,
    tokensByDay: zeros(),
    costByDay: zeros(),
    inputByDay: zeros(),
    cacheReadByDay: zeros(),
    messages: 0,
    costUsd: null,
    sources: { sessions: part(), bots: part() },
    sessionIds: new Set(),
    botIds: new Set(),
    agents: new Set(),
  };
}

function add(values: number[], i: number, value: number): void {
  values[i] = (values[i] ?? 0) + value;
}

function addTokens(into: TokenCounts, row: TokenCounts): void {
  into.inputTokens += row.inputTokens;
  into.outputTokens += row.outputTokens;
  into.cacheReadTokens += row.cacheReadTokens;
  into.cacheWriteTokens += row.cacheWriteTokens;
}

/** A source's figures as read: a cost null when it spent tokens and none had a price. */
function toFigures({ priced, ...figures }: SourceAccumulator): AnalyticsSourceFigures {
  return {
    ...figures,
    costUsd: priced ? figures.costUsd : figures.tokens > 0 ? null : 0,
  };
}

function toModel({
  sessionIds,
  botIds,
  agents,
  inputByDay,
  cacheReadByDay,
  ...model
}: ModelAccumulator): AnalyticsModel {
  return {
    ...model,
    cacheHitByDay: inputByDay.map((input, i) =>
      input > 0 ? (cacheReadByDay[i] ?? 0) / input : null,
    ),
    sessions: sessionIds.size,
    agents: [...agents].sort(),
    bots: botIds.size,
  };
}

/** The bots as one row of the totals: tokens, cost and tool calls, no time and no plan share. */
function botTotals(bots: AnalyticsSourceFigures): AnalyticsTotals {
  return {
    ...emptyTotals(),
    tokens: bots.tokens,
    costUsd: bots.costUsd,
    unpricedTokens: bots.unpricedTokens,
    toolCalls: bots.toolCalls,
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
