import { Injectable } from '@nestjs/common';
import type { SessionLabel } from '../sessions/database/session-analytics.repository.port';
import type {
  AnalyticsPeriod,
  AnalyticsSessionRow,
  AnalyticsTotals,
} from './domain/analytics-report.policy';
import {
  AnalyticsProjectDto,
  AnalyticsResponseDto,
  AnalyticsSessionDto,
  AnalyticsTaskDto,
  AnalyticsTotalsDto,
} from './dtos/analytics.response.dto';

export interface AnalyticsSourcesForResponse {
  range: { from: string; to: string; timeZone: string; projectId: string | null };
  days: string[];
  period: AnalyticsPeriod;
  /** The sessions the answer lists, in the period's order. */
  listed: readonly AnalyticsSessionRow[];
  truncated: boolean;
  labels: readonly SessionLabel[];
  taskIdsOf: ReadonlyMap<string, string[]>;
  projects: ReadonlyMap<string, AnalyticsTotals & { sessions: number }>;
  tasks: ReadonlyMap<string, AnalyticsTotals & { sessions: number }>;
  taskTitles: ReadonlyMap<string, string>;
  previous: { from: string; to: string; period: AnalyticsPeriod } | null;
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const round4 = (value: number) => Math.round(value * 10_000) / 10_000;
const byAttended = (a: AnalyticsTotals, b: AnalyticsTotals) =>
  b.attendedSeconds - a.attendedSeconds || (b.costUsd ?? 0) - (a.costUsd ?? 0);

/** Analytics' measured rows, as the response the Analytics screen draws. */
@Injectable()
export class AnalyticsMapper {
  toResponse(sources: AnalyticsSourcesForResponse): AnalyticsResponseDto {
    const { period } = sources;
    const dto = new AnalyticsResponseDto();
    Object.assign(dto, sources.range);
    dto.days = sources.days;
    dto.totals = this.toTotals(period.totals);
    dto.openByDay = period.openByDay;
    dto.attendedByDay = period.attendedByDay;
    dto.tokensByDay = period.tokensByDay;
    dto.costByDay = period.costByDay.map(round2);
    dto.messagesByHour = period.messagesByHour;
    dto.unpricedModels = period.unpricedModels;
    dto.models = period.models.map((model) => ({
      ...model,
      costUsd: model.costUsd === null ? null : round2(model.costUsd),
    }));
    const previousCalls = new Map(
      (sources.previous?.period.tools ?? []).map((tool) => [tool.tool, tool.calls]),
    );
    dto.tools = period.tools.map((tool) => ({
      ...tool,
      previousCalls: sources.previous ? (previousCalls.get(tool.tool) ?? 0) : null,
    }));
    const labels = new Map(sources.labels.map((label) => [label.sessionId, label]));
    dto.sessions = sources.listed.map((row) => {
      const session = Object.assign(new AnalyticsSessionDto(), this.toTotals(row));
      const label = labels.get(row.sessionId);
      session.sessionId = row.sessionId;
      session.projectId = row.projectId;
      session.name = label?.name ?? '';
      session.agent = label?.agent ?? '';
      session.taskIds = sources.taskIdsOf.get(row.sessionId) ?? [];
      return session;
    });
    dto.sessionsTruncated = sources.truncated;
    dto.projects = [...sources.projects]
      .sort(([, a], [, b]) => byAttended(a, b))
      .map(([projectId, totals]) =>
        Object.assign(new AnalyticsProjectDto(), this.toTotals(totals), {
          projectId,
          sessions: totals.sessions,
        }),
      );
    dto.tasks = [...sources.tasks]
      .sort(([, a], [, b]) => byAttended(a, b))
      .map(([taskId, totals]) =>
        Object.assign(new AnalyticsTaskDto(), this.toTotals(totals), {
          taskId,
          title: sources.taskTitles.get(taskId) ?? '',
          sessions: totals.sessions,
        }),
      );
    dto.previous = sources.previous ? this.toTotals(sources.previous.period.totals) : null;
    dto.previousFrom = sources.previous?.from ?? null;
    dto.previousTo = sources.previous?.to ?? null;
    return dto;
  }

  private toTotals(totals: AnalyticsTotals): AnalyticsTotalsDto {
    const dto = new AnalyticsTotalsDto();
    dto.attendedSeconds = totals.attendedSeconds;
    dto.openSeconds = totals.openSeconds;
    dto.tokens = totals.tokens;
    dto.costUsd = totals.costUsd === null ? null : round2(totals.costUsd);
    dto.unpricedTokens = totals.unpricedTokens;
    dto.fiveHourPercent = totals.fiveHourPercent === null ? null : round4(totals.fiveHourPercent);
    dto.sevenDayPercent = totals.sevenDayPercent === null ? null : round4(totals.sevenDayPercent);
    dto.toolCalls = totals.toolCalls;
    return dto;
  }
}
