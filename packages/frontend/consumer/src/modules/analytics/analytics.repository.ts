import {
  type AnalyticsBreakdownResponseDto,
  type AnalyticsResponseDto,
  type AnalyticsTotalsDto,
  type BotAnalyticsResponseDto,
  heyApiSdk,
  type LimitAnalyticsResponseDto,
  type SessionAnalyticsBreakdownResponseDto,
  type SessionAnalyticsResponseDto,
  type ToolAnalyticsBreakdownResponseDto,
  type ToolAnalyticsResponseDto,
  type ToolAnalyticsToolDto,
} from '@oppenheimer/api-client';
import { callApi } from '@oppenheimer/frontend-core/kernel';
import { injectable } from 'inversify';
import type {
  LimitAnalytics,
  LimitAnalyticsQuery,
  ToolAnalytics,
  ToolAnalyticsBreakdown,
  ToolAnalyticsBreakdownQuery,
  ToolAnalyticsQuery,
  ToolAnalyticsTool,
} from './ai-pages';
import type {
  Analytics,
  AnalyticsBreakdown,
  AnalyticsBreakdownQuery,
  AnalyticsQuery,
  AnalyticsSourceFigures,
  AnalyticsTotals,
} from './analytics';
import { AnalyticsErrors } from './analytics.errors';
import type { BotAnalytics, BotAnalyticsQuery } from './bot-analytics';
import type {
  SessionAnalytics,
  SessionAnalyticsBreakdown,
  SessionAnalyticsBreakdownQuery,
  SessionAnalyticsQuery,
} from './session-analytics';

/** A row's figures, with what was not measured as `null` whether the API left it out or sent it. */
function toTotals(data: AnalyticsTotalsDto): AnalyticsTotals {
  return {
    attendedSeconds: data.attendedSeconds,
    openSeconds: data.openSeconds,
    tokens: data.tokens,
    costUsd: data.costUsd ?? null,
    unpricedTokens: data.unpricedTokens,
    fiveHourPercent: data.fiveHourPercent ?? null,
    sevenDayPercent: data.sevenDayPercent ?? null,
    toolCalls: data.toolCalls,
  };
}

function toSource(data: AnalyticsResponseDto['bySource']['sessions']): AnalyticsSourceFigures {
  return { ...data, costUsd: data.costUsd ?? null };
}

function toAnalytics(data: AnalyticsResponseDto): Analytics {
  return {
    from: data.from,
    to: data.to,
    days: data.days,
    totals: toTotals(data.totals),
    bySource: {
      sessions: toSource(data.bySource.sessions),
      bots: data.bySource.bots ? toSource(data.bySource.bots) : null,
    },
    botsLeftOut: data.botsLeftOut,
    openByDay: data.openByDay,
    attendedByDay: data.attendedByDay,
    tokensByDay: data.tokensByDay,
    costByDay: data.costByDay,
    messagesByHour: data.messagesByHour,
    unpricedModels: data.unpricedModels,
    models: data.models.map((row) => ({
      ...row,
      costUsd: row.costUsd ?? null,
      sources: {
        sessions: { ...row.sources.sessions, costUsd: row.sources.sessions.costUsd ?? null },
        bots: { ...row.sources.bots, costUsd: row.sources.bots.costUsd ?? null },
      },
    })),
    tools: data.tools.map((row) => ({
      ...row,
      server: row.server ?? null,
      errors: row.errors ?? null,
      previousCalls: row.previousCalls ?? null,
    })),
    previous: data.previous ? toTotals(data.previous) : null,
  };
}

/** The Sessions tab's read, with what was not measured as `null` whether the API left it out or sent it. */
function toSessionAnalytics(data: SessionAnalyticsResponseDto): SessionAnalytics {
  const { totals } = data;
  return {
    ...data,
    projectId: data.projectId ?? null,
    totals: {
      ...totals,
      workingSeconds: totals.workingSeconds ?? null,
      blockedSeconds: totals.blockedSeconds ?? null,
      idleSeconds: totals.idleSeconds ?? null,
      answerMedianSeconds: totals.answerMedianSeconds ?? null,
      answerP75Seconds: totals.answerP75Seconds ?? null,
      sessionsPerTask: totals.sessionsPerTask ?? null,
    },
    waitingByDay: data.waitingByDay.map((day) => ({
      medianSeconds: day.medianSeconds ?? null,
      p75Seconds: day.p75Seconds ?? null,
      answers: day.answers,
    })),
    slowestHour: data.slowestHour ?? null,
  };
}

function toSessionBreakdown({
  data,
  meta,
}: SessionAnalyticsBreakdownResponseDto): SessionAnalyticsBreakdown {
  return {
    rows: data.map((row) => ({
      id: row.id,
      name: row.name ?? null,
      projectId: row.projectId ?? null,
      sessions: row.sessions,
      durationSeconds: row.durationSeconds,
      workingSeconds: row.workingSeconds ?? null,
      blockedSeconds: row.blockedSeconds ?? null,
      restarts: row.restarts,
      pullsFollowed: row.pullsFollowed,
      attendedSeconds: row.attendedSeconds,
      costUsd: row.costUsd ?? null,
    })),
    total: meta.total,
    page: meta.page,
    limit: meta.limit,
    pages: meta.totalPages,
  };
}

/** The Bots tab's read, with what was not measured as `null` whether the API left it out or sent it. */
function toBotAnalytics(data: BotAnalyticsResponseDto): BotAnalytics {
  const { totals } = data;
  return {
    ...data,
    totals: {
      ...totals,
      endedWell: totals.endedWell ?? null,
      costUsd: totals.costUsd ?? null,
      decideMedianMs: totals.decideMedianMs ?? null,
      decideP75Ms: totals.decideP75Ms ?? null,
    },
    endings: data.endings.map((row) => ({ ...row, failure: row.failure ?? null })),
    waiting: data.waiting.map((row) => ({
      ...row,
      botName: row.botName ?? null,
      medianDecideMs: row.medianDecideMs ?? null,
      p75DecideMs: row.p75DecideMs ?? null,
    })),
    automations: data.automations.map((row) => ({ ...row, botId: row.botId ?? null })),
    rows: data.rows.map((row) => ({
      ...row,
      name: row.name ?? null,
      endedWell: row.endedWell ?? null,
      costUsd: row.costUsd ?? null,
      turnMedianMs: row.turnMedianMs ?? null,
      turnP75Ms: row.turnP75Ms ?? null,
    })),
  };
}

/** A tool's row, with failures nobody reported as `null` whether the API left them out or sent them. */
function toTool(row: ToolAnalyticsToolDto): ToolAnalyticsTool {
  return {
    source: row.source,
    tool: row.tool,
    server: row.server ?? null,
    calls: row.calls,
    errors: row.errors ?? null,
    measuredCalls: row.measuredCalls,
    previousCalls: row.previousCalls,
  };
}

/** AI's Tools page, with failures nobody reported as `null` whether the API left them out or sent them. */
function toToolAnalytics(data: ToolAnalyticsResponseDto): ToolAnalytics {
  const calls = <T extends { errors?: number | null }>(row: T) => ({
    ...row,
    errors: row.errors ?? null,
  });
  return {
    from: data.from,
    to: data.to,
    previousFrom: data.previousFrom,
    previousTo: data.previousTo,
    botsLeftOut: data.botsLeftOut,
    days: data.days,
    totals: calls(data.totals),
    bySource: {
      sessions: calls(data.bySource.sessions),
      bots: data.bySource.bots ? calls(data.bySource.bots) : null,
    },
    callsByDay: { sessions: data.callsByDay.sessions, bots: data.callsByDay.bots ?? null },
    errorsByDay: data.errorsByDay,
    grown: data.grown.map(toTool),
    failing: data.failing.map((row) => ({ ...toTool(row), rate: row.rate })),
    servers: data.servers.map(calls),
  };
}

function toToolBreakdown({
  data,
  meta,
}: ToolAnalyticsBreakdownResponseDto): ToolAnalyticsBreakdown {
  return {
    rows: data.map(toTool),
    total: meta.total,
    page: meta.page,
    limit: meta.limit,
    pages: meta.totalPages,
  };
}

/** AI's Limits page, with what was not measured as `null` whether the API left it out or sent it. */
function toLimitAnalytics(data: LimitAnalyticsResponseDto): LimitAnalytics {
  return {
    ...data,
    series: data.series.map((row) => ({ ...row, measuredFrom: row.measuredFrom ?? null })),
    pace: data.pace.map((row) => ({
      ...row,
      gap: row.gap ?? null,
      usedPercent: row.usedPercent ?? null,
      observedAt: row.observedAt ?? null,
      windowStartsAt: row.windowStartsAt ?? null,
      resetsAt: row.resetsAt ?? null,
      perDay: row.perDay ?? null,
      projectedPercent: row.projectedPercent ?? null,
      runsOutAt: row.runsOutAt ?? null,
    })),
  };
}

function toBreakdown({ data, meta }: AnalyticsBreakdownResponseDto): AnalyticsBreakdown {
  return {
    rows: data.map((row) => ({
      ...toTotals(row),
      id: row.id,
      name: row.name ?? null,
      projectId: row.projectId ?? null,
      sessions: row.sessions,
    })),
    total: meta.total,
    page: meta.page,
    limit: meta.limit,
    pages: meta.totalPages,
  };
}

/** Analytics' one read: a range of the reader's days, against the range before it unless asked not to. */
@injectable()
export class AnalyticsRepository {
  find({ compare = true, ...range }: AnalyticsQuery): Promise<Analytics> {
    return callApi(AnalyticsErrors.FETCH_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findAnalytics({ query: compare ? { ...range, compare: 'true' } : range }),
      );
      return toAnalytics(data);
    });
  }

  /** One page of where a range went, by session, task or project, most attended first. */
  breakdown(query: AnalyticsBreakdownQuery): Promise<AnalyticsBreakdown> {
    return callApi(AnalyticsErrors.FETCH_FAILED, async (api) =>
      toBreakdown(await api.body(heyApiSdk.findAnalyticsBreakdown({ query }))),
    );
  }

  /** AI's Tools page: the agents' and the bots' tool calls over a range of the reader's days. */
  tools(query: ToolAnalyticsQuery): Promise<ToolAnalytics> {
    return callApi(AnalyticsErrors.FETCH_FAILED, async (api) =>
      toToolAnalytics(await api.body(heyApiSdk.findToolAnalytics({ query }))),
    );
  }

  /** One page of every tool called over a range, most calls first. */
  toolsBreakdown(query: ToolAnalyticsBreakdownQuery): Promise<ToolAnalyticsBreakdown> {
    return callApi(AnalyticsErrors.FETCH_FAILED, async (api) =>
      toToolBreakdown(await api.body(heyApiSdk.findToolAnalyticsBreakdown({ query }))),
    );
  }

  /** AI's Limits page: the plan's windows over a range of the reader's days. */
  limits(query: LimitAnalyticsQuery): Promise<LimitAnalytics> {
    return callApi(AnalyticsErrors.FETCH_FAILED, async (api) =>
      toLimitAnalytics(await api.body(heyApiSdk.findLimitAnalytics({ query }))),
    );
  }

  /** The Sessions tab: what the sessions did over a range of the reader's days. */
  sessions(query: SessionAnalyticsQuery): Promise<SessionAnalytics> {
    return callApi(AnalyticsErrors.FETCH_FAILED, async (api) =>
      toSessionAnalytics(await api.body(heyApiSdk.findSessionAnalytics({ query }))),
    );
  }

  /** One page of the Sessions tab's table, by session, task or project, waited on you first. */
  sessionsBreakdown(query: SessionAnalyticsBreakdownQuery): Promise<SessionAnalyticsBreakdown> {
    return callApi(AnalyticsErrors.FETCH_FAILED, async (api) =>
      toSessionBreakdown(await api.body(heyApiSdk.findSessionAnalyticsBreakdown({ query }))),
    );
  }

  /** The Bots tab: what the bots did over a range of the reader's days. */
  bots(query: BotAnalyticsQuery): Promise<BotAnalytics> {
    return callApi(AnalyticsErrors.FETCH_FAILED, async (api) =>
      toBotAnalytics(await api.body(heyApiSdk.findBotAnalytics({ query }))),
    );
  }
}
