import {
  type AnalyticsSource,
  type BotId,
  type HostId,
  mcpServerOf,
  type ProjectId,
  type SessionId,
  type TaskId,
  type AnalyticsModel as WireModel,
  type AnalyticsModelSource as WireModelSource,
  type AnalyticsSourceFigures as WireSourceFigures,
  type AnalyticsTotals as WireTotals,
} from '@oppenheimer/shared';
import { CostTally, costWeightOf, type TokenCounts } from '@oppenheimer/shared/pricing';
import type { PlanLimitWindow } from '@oppenheimer/shared/protocol';
import { compareCosts, sumCosts } from '../../sessions/domain/usage/session-cost.policy';
import { type HourlyWork, planShares } from './plan-share.policy';

/**
 * The figures as this module computes them: the wire's own, but with each cost
 * the exact decimal string it was summed to. `AnalyticsResponseMapper` makes it the
 * number of cents the wire carries.
 */
export interface AnalyticsTotals extends Omit<WireTotals, 'costUsd'> {
  costUsd: string | null;
}

export interface AnalyticsModelSource extends Omit<WireModelSource, 'costUsd'> {
  costUsd: string | null;
}

export interface AnalyticsSourceFigures extends Omit<WireSourceFigures, 'costUsd' | 'costByDay'> {
  costUsd: string | null;
  costByDay: string[];
}

export interface AnalyticsModel extends Omit<WireModel, 'costUsd' | 'costByDay' | 'sources'> {
  costUsd: string | null;
  costByDay: string[];
  sources: Record<AnalyticsSource, AnalyticsModelSource>;
}

/** The session a measured row is about. */
interface Measured {
  sessionId: SessionId;
  projectId: ProjectId;
  hostId: HostId | null;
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
  hostId: HostId;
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
  botId: BotId;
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

export interface AnalyticsTool {
  /** Whose tool: an agent's in a session, or a bot's own. */
  source: AnalyticsSource;
  tool: string;
  /** The MCP server an `mcp__server__tool` belongs to; null for the agent's own tools. */
  server: string | null;
  calls: number;
  errors: number | null;
}

export interface AnalyticsSessionRow extends AnalyticsTotals {
  sessionId: SessionId;
  projectId: ProjectId;
}

/** One range, measured: the totals, by day, by model and tool, and per session. */
export interface AnalyticsPeriod {
  /** Sessions and bots together; time and the plan's share are the sessions' alone. */
  totals: AnalyticsTotals;
  /** The spend split by where it came from; `bots` null when they were left out. */
  bySource: { sessions: AnalyticsSourceFigures; bots: AnalyticsSourceFigures | null };
  openByDay: number[];
  attendedByDay: number[];
  tokensByDay: number[];
  costByDay: string[];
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
  projectId: ProjectId | null,
): AnalyticsPeriod {
  const dayIndex = new Map(days.map((day, i) => [day, i]));
  const zeros = () => days.map(() => 0);
  const inProject = (row: Measured) => projectId === null || row.projectId === projectId;

  const shares = planShares(input.readings, hourlyWork(input.tokens), input.start, input.end);
  const reporting = (window: PlanLimitWindow) =>
    new Set(
      input.readings.filter((r) => r.window === window).map((r) => accountKey(r.hostId, r.agent)),
    );
  const reportsFiveHour = reporting('five_hour');
  const reportsSevenDay = reporting('seven_day');

  const sessions = new Map<
    string,
    AnalyticsSessionRow & { accounts: Set<string>; cost: CostTally }
  >();
  const sessionOf = (row: Measured) => {
    let found = sessions.get(row.sessionId);
    if (!found) {
      found = {
        sessionId: row.sessionId,
        projectId: row.projectId,
        ...emptyTotals(),
        accounts: new Set(),
        cost: new CostTally(),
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
    source: AnalyticsSource,
    row: { model: string; day: string; messages: number } & TokenCounts,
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
    if (figures.cost.add(row.model, row)) {
      model.cost.add(row.model, row);
      part.cost.add(row.model, row);
    } else {
      figures.unpricedTokens += tokens;
      if (tokens > 0) unpriced.add(row.model);
    }
    const i = dayIndex.get(row.day);
    if (i === undefined) return;
    add(figures.tokensByDay, i, tokens);
    figures.costOfDay[i]?.add(row.model, row);
    add(model.tokensByDay, i, tokens);
    model.costOfDay[i]?.add(row.model, row);
    add(model.inputByDay, i, row.inputTokens + row.cacheReadTokens + row.cacheWriteTokens);
    add(model.cacheReadByDay, i, row.cacheReadTokens);
  };

  for (const row of input.tokens.filter(inProject)) {
    const session = sessionOf(row);
    const tokens = tokensOf(row);
    session.tokens += tokens;
    if (!session.cost.add(row.model, row)) session.unpricedTokens += tokens;
    spend('sessions', row);
    const model = modelOf(row.model);
    model.messages += row.messages;
    model.sessionIds.add(row.sessionId);
    model.agents.add(row.agent);
    if (dayIndex.has(row.day)) {
      messagesByHour[row.hourOfDay] = (messagesByHour[row.hourOfDay] ?? 0) + row.messages;
    }
  }
  for (const row of input.bots?.usage ?? []) {
    spend('bots', row);
    modelOf(row.model).botIds.add(row.botId);
  }

  const tools = new Map<string, AnalyticsTool>();
  const toolOf = (source: AnalyticsSource, name: string, server: string | null) => {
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

  const rows = [...sessions.values()].map(({ accounts, cost, ...session }) => {
    const share = shares.get(session.sessionId);
    const reports = (accountsReporting: Set<string>) =>
      [...accounts].some((account) => accountsReporting.has(account));
    return {
      ...session,
      costUsd: cost.usdDecimal() ?? (session.tokens > 0 ? null : '0'),
      fiveHourPercent: reports(reportsFiveHour) ? (share?.fiveHour ?? 0) : null,
      sevenDayPercent: reports(reportsSevenDay) ? (share?.sevenDay ?? 0) : null,
    };
  });
  rows.sort(
    (a, b) =>
      b.attendedSeconds - a.attendedSeconds ||
      compareCosts(b.costUsd ?? '0', a.costUsd ?? '0') ||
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
    costByDay: days.map((_, i) =>
      sumCosts([sessionFigures.costByDay[i] ?? '0', bots?.costByDay[i] ?? '0']),
    ),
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
  const known = (pick: (row: AnalyticsTotals) => number | null) =>
    rows.map(pick).filter((value): value is number => value !== null);
  const nullable = (pick: (row: AnalyticsTotals) => number | null) => {
    const values = known(pick);
    return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0);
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
  totals.costUsd =
    anyUnpriced && !anyPriced ? null : sumCosts(rows.map((row) => row.costUsd ?? '0'));
  totals.fiveHourPercent = nullable((row) => row.fiveHourPercent);
  totals.sevenDayPercent = nullable((row) => row.sevenDayPercent);
  return totals;
}

/**
 * Session rows rolled up by what holds them (a project, a task): each group's
 * totals and how many sessions it counts. A session in two groups counts in
 * both, so groups are not summed into a total.
 */
export function rollUp<Group extends string>(
  rows: readonly AnalyticsSessionRow[],
  groupsOf: (row: AnalyticsSessionRow) => readonly Group[],
): Map<Group, AnalyticsTotals & { sessions: number }> {
  const members = new Map<Group, AnalyticsSessionRow[]>();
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
  holders: readonly { sessionId: SessionId; taskId: TaskId }[],
): Map<SessionId, TaskId[]> {
  const taskIdsOf = new Map<SessionId, TaskId[]>();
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
    costUsd: '0',
    unpricedTokens: 0,
    fiveHourPercent: null,
    sevenDayPercent: null,
    toolCalls: 0,
  };
}

/** What a source or a model cost, over the range and by day. */
interface CostAccumulator {
  cost: CostTally;
  costOfDay: CostTally[];
}

type SourceAccumulator = Omit<AnalyticsSourceFigures, 'costUsd' | 'costByDay'> & CostAccumulator;

type ModelSourceAccumulator = Omit<AnalyticsModelSource, 'costUsd'> & { cost: CostTally };

interface ModelAccumulator
  extends Omit<
      AnalyticsModel,
      'sessions' | 'agents' | 'bots' | 'cacheHitByDay' | 'costUsd' | 'costByDay' | 'sources'
    >,
    CostAccumulator {
  sources: Record<AnalyticsSource, ModelSourceAccumulator>;
  inputByDay: number[];
  cacheReadByDay: number[];
  sessionIds: Set<SessionId>;
  botIds: Set<BotId>;
  agents: Set<string>;
}

function emptySource(days: number): SourceAccumulator {
  return {
    tokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    unpricedTokens: 0,
    messages: 0,
    toolCalls: 0,
    tokensByDay: Array.from({ length: days }, () => 0),
    ...emptyCost(days),
  };
}

function emptyCost(days: number): CostAccumulator {
  return {
    cost: new CostTally(),
    costOfDay: Array.from({ length: days }, () => new CostTally()),
  };
}

function emptyModel(model: string, days: number): ModelAccumulator {
  const zeros = () => Array.from({ length: days }, () => 0);
  const part = (): ModelSourceAccumulator => ({
    tokens: 0,
    messages: 0,
    cost: new CostTally(),
  });
  return {
    model,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    tokens: 0,
    tokensByDay: zeros(),
    inputByDay: zeros(),
    cacheReadByDay: zeros(),
    messages: 0,
    ...emptyCost(days),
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
function toFigures({ cost, costOfDay, ...figures }: SourceAccumulator): AnalyticsSourceFigures {
  return {
    ...figures,
    costUsd: cost.usdDecimal() ?? (figures.tokens > 0 ? null : '0'),
    costByDay: costOfDay.map(dayCost),
  };
}

/** A day's cost on a chart, 0 when nothing with a price was spent on it. */
const dayCost = (cost: CostTally): string => cost.usdDecimal() ?? '0';

function toModel({
  sessionIds,
  botIds,
  agents,
  inputByDay,
  cacheReadByDay,
  cost,
  costOfDay,
  sources,
  ...model
}: ModelAccumulator): AnalyticsModel {
  const part = ({ cost: spent, ...figures }: ModelSourceAccumulator): AnalyticsModelSource => ({
    ...figures,
    costUsd: spent.usdDecimal(),
  });
  return {
    ...model,
    costUsd: cost.usdDecimal(),
    costByDay: costOfDay.map(dayCost),
    sources: { sessions: part(sources.sessions), bots: part(sources.bots) },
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
function hourlyWork(tokens: readonly TokenHour[]): HourlyWork[] {
  const work = new Map<string, HourlyWork>();
  for (const row of tokens) {
    if (!row.hostId) continue;
    const key = `${row.sessionId}\u0000${row.hourStart}`;
    const found = work.get(key) ?? {
      sessionId: row.sessionId,
      hostId: row.hostId,
      agent: row.agent,
      hourStart: row.hourStart,
      costWeight: null,
      tokens: 0,
    };
    found.tokens += tokensOf(row);
    const weight = costWeightOf(row.model, row);
    if (weight !== null) found.costWeight = (found.costWeight ?? 0) + weight;
    work.set(key, found);
  }
  return [...work.values()];
}

function accountKey(hostId: HostId, agent: string): string {
  return `${hostId}\u0000${agent}`;
}
