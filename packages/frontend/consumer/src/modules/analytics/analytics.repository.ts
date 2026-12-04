import {
  type AnalyticsResponseDto,
  type AnalyticsTotalsDto,
  heyApiSdk,
} from '@oppenheimer/api-client';
import { callApi } from '@oppenheimer/frontend-core';
import { injectable } from 'inversify';
import type { Analytics, AnalyticsQuery, AnalyticsTotals } from './analytics';
import { AnalyticsErrors } from './analytics.errors';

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

function toAnalytics(data: AnalyticsResponseDto): Analytics {
  return {
    from: data.from,
    to: data.to,
    days: data.days,
    totals: toTotals(data.totals),
    openByDay: data.openByDay,
    attendedByDay: data.attendedByDay,
    tokensByDay: data.tokensByDay,
    costByDay: data.costByDay,
    messagesByHour: data.messagesByHour,
    unpricedModels: data.unpricedModels,
    models: data.models.map((row) => ({ ...row, costUsd: row.costUsd ?? null })),
    tools: data.tools.map((row) => ({
      ...row,
      server: row.server ?? null,
      errors: row.errors ?? null,
      previousCalls: row.previousCalls ?? null,
    })),
    sessions: data.sessions.map((row) => ({
      ...toTotals(row),
      sessionId: row.sessionId,
      name: row.name,
      projectId: row.projectId,
      agent: row.agent,
      taskIds: row.taskIds,
    })),
    sessionsTruncated: data.sessionsTruncated,
    projects: data.projects.map((row) => ({
      ...toTotals(row),
      projectId: row.projectId,
      sessions: row.sessions,
    })),
    tasks: data.tasks.map((row) => ({
      ...toTotals(row),
      taskId: row.taskId,
      title: row.title,
      sessions: row.sessions,
    })),
    previous: data.previous ? toTotals(data.previous) : null,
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
}
