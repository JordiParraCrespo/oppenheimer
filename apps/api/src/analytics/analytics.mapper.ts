import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { AnalyticsBreakdownGroup } from '@oppenheimer/shared';
import type { SessionLabel } from '../sessions/database/session-analytics.repository.port';
import type { SessionActivityReport } from '../sessions/domain/session-activity.policy';
import type { AnalyticsBreakdownPage } from './domain/analytics-breakdown.policy';
import type {
  AnalyticsPeriod,
  AnalyticsSourceFigures,
  AnalyticsTotals,
} from './domain/analytics-report.policy';
import type { PlanLimits } from './domain/plan-limits.policy';
import type {
  SessionTabBreakdownRow,
  SessionTabGroup,
  sessionsPerTask,
  sessionTabTotals,
} from './domain/session-tab.policy';
import type { ToolReport } from './domain/tool-analytics.policy';
import {
  AnalyticsResponseDto,
  AnalyticsSourceFiguresDto,
  AnalyticsTotalsDto,
} from './dtos/analytics.response.dto';
import {
  AnalyticsBreakdownResponseDto,
  AnalyticsBreakdownRowDto,
} from './dtos/analytics-breakdown.response.dto';
import { LimitAnalyticsResponseDto } from './dtos/limit-analytics.response.dto';
import {
  SessionAnalyticsFiguresDto,
  SessionAnalyticsResponseDto,
  SessionAnalyticsTotalsDto,
} from './dtos/session-analytics.response.dto';
import {
  SessionAnalyticsBreakdownResponseDto,
  SessionAnalyticsBreakdownRowDto,
} from './dtos/session-analytics-breakdown.response.dto';
import { ToolAnalyticsResponseDto } from './dtos/tool-analytics.response.dto';

export interface AnalyticsSourcesForResponse {
  range: { from: string; to: string; timeZone: string; projectId: string | null };
  botsLeftOut: boolean;
  days: string[];
  period: AnalyticsPeriod;
  previous: { from: string; to: string; period: AnalyticsPeriod } | null;
}

export interface BreakdownSourcesForResponse {
  group: AnalyticsBreakdownGroup;
  page: AnalyticsBreakdownPage;
  /** The names of the page's sessions; empty for tasks and projects. */
  labels: readonly SessionLabel[];
  taskTitles: ReadonlyMap<string, string>;
}

export interface ToolSourcesForResponse {
  range: { from: string; to: string; timeZone: string; projectId: string | null };
  previous: { from: string; to: string };
  botsLeftOut: boolean;
  days: string[];
  report: ToolReport;
}

export interface LimitSourcesForResponse {
  range: { from: string; to: string; timeZone: string };
  days: string[];
  now: number;
  limits: PlanLimits;
}

export interface SessionTabSourcesForResponse {
  range: { from: string; to: string; timeZone: string; projectId: string | null };
  days: string[];
  report: SessionActivityReport;
  totals: ReturnType<typeof sessionTabTotals>;
  perTask: ReturnType<typeof sessionsPerTask>;
}

export interface SessionBreakdownSourcesForResponse {
  group: AnalyticsBreakdownGroup;
  page: AnalyticsBreakdownPage<SessionTabBreakdownRow>;
  /** The names of the page's sessions; empty for tasks and projects. */
  labels: readonly SessionLabel[];
  taskTitles: ReadonlyMap<string, string>;
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const round4 = (value: number) => Math.round(value * 10_000) / 10_000;
const cents = (value: number | null) => (value === null ? null : round2(value));
const seconds = (value: number | null) => (value === null ? null : Math.round(value));

/** Analytics' measured rows, as the response the Analytics screen draws. */
@Injectable()
export class AnalyticsMapper {
  toResponse(sources: AnalyticsSourcesForResponse): AnalyticsResponseDto {
    const { period } = sources;
    const dto = new AnalyticsResponseDto();
    Object.assign(dto, sources.range);
    dto.days = sources.days;
    dto.totals = this.toTotals(period.totals);
    dto.botsLeftOut = sources.botsLeftOut;
    dto.bySource = {
      sessions: this.toSource(period.bySource.sessions),
      bots: period.bySource.bots ? this.toSource(period.bySource.bots) : null,
    };
    dto.openByDay = period.openByDay;
    dto.attendedByDay = period.attendedByDay;
    dto.tokensByDay = period.tokensByDay;
    dto.costByDay = period.costByDay.map(round2);
    dto.messagesByHour = period.messagesByHour;
    dto.unpricedModels = period.unpricedModels;
    dto.models = period.models.map((model) => ({
      ...model,
      costUsd: cents(model.costUsd),
      costByDay: model.costByDay.map(round2),
      cacheHitByDay: model.cacheHitByDay.map((share) => (share === null ? null : round4(share))),
      sources: {
        sessions: { ...model.sources.sessions, costUsd: cents(model.sources.sessions.costUsd) },
        bots: { ...model.sources.bots, costUsd: cents(model.sources.bots.costUsd) },
      },
    }));
    const toolKey = (tool: { source: string; tool: string }) => `${tool.source}\u0000${tool.tool}`;
    const previousCalls = new Map(
      (sources.previous?.period.tools ?? []).map((tool) => [toolKey(tool), tool.calls]),
    );
    dto.tools = period.tools.map((tool) => ({
      ...tool,
      previousCalls: sources.previous ? (previousCalls.get(toolKey(tool)) ?? 0) : null,
    }));
    dto.previous = sources.previous ? this.toTotals(sources.previous.period.totals) : null;
    dto.previousFrom = sources.previous?.from ?? null;
    dto.previousTo = sources.previous?.to ?? null;
    return dto;
  }

  /** One page of the breakdown; a row's name is its session's or its task's. */
  toBreakdownResponse(sources: BreakdownSourcesForResponse): AnalyticsBreakdownResponseDto {
    const { page } = sources;
    const names = new Map(sources.labels.map((label) => [label.sessionId, label.name]));
    const nameOf = (id: string) =>
      sources.group === 'sessions'
        ? (names.get(id) ?? '')
        : sources.group === 'tasks'
          ? (sources.taskTitles.get(id) ?? '')
          : null;
    return Object.assign(new AnalyticsBreakdownResponseDto(), {
      data: page.rows.map((row) =>
        Object.assign(new AnalyticsBreakdownRowDto(), this.toTotals(row), {
          id: row.id,
          name: nameOf(row.id),
          projectId: row.projectId,
          sessions: row.sessions,
        }),
      ),
      meta: toPageMeta({ count: page.total, page: page.page, limit: page.limit }),
    });
  }

  /** AI's Tools page, as read. */
  toToolsResponse(sources: ToolSourcesForResponse): ToolAnalyticsResponseDto {
    const { report } = sources;
    return Object.assign(new ToolAnalyticsResponseDto(), sources.range, {
      previousFrom: sources.previous.from,
      previousTo: sources.previous.to,
      botsLeftOut: sources.botsLeftOut,
      days: sources.days,
      totals: report.totals,
      bySource: report.bySource,
      callsByDay: report.callsByDay,
      errorsByDay: report.errorsByDay,
      tools: report.tools,
      servers: report.servers,
    });
  }

  /** AI's Limits page: percents to two places. */
  toLimitsResponse(sources: LimitSourcesForResponse): LimitAnalyticsResponseDto {
    const { limits } = sources;
    const points = (value: number | null) => (value === null ? null : round2(value));
    return Object.assign(new LimitAnalyticsResponseDto(), sources.range, {
      days: sources.days,
      now: sources.now,
      buckets: limits.buckets,
      series: limits.series.map((series) => ({ ...series, values: series.values.map(points) })),
      pace: limits.pace.map((pace) => ({
        ...pace,
        perDay: points(pace.perDay),
        projectedPercent: points(pace.projectedPercent),
        runsOutAt: pace.runsOutAt === null ? null : Math.round(pace.runsOutAt),
      })),
    });
  }

  /** The Sessions tab's figures, as the screen draws them: whole seconds, cents. */
  toSessionsResponse(sources: SessionTabSourcesForResponse): SessionAnalyticsResponseDto {
    const { report } = sources;
    const dto = new SessionAnalyticsResponseDto();
    Object.assign(dto, sources.range);
    dto.days = sources.days;
    dto.totals = Object.assign(new SessionAnalyticsTotalsDto(), sources.totals, {
      workingSeconds: seconds(sources.totals.workingSeconds),
      blockedSeconds: seconds(sources.totals.blockedSeconds),
      idleSeconds: seconds(sources.totals.idleSeconds),
      answers: report.answers.count,
      answerMedianSeconds: seconds(report.answers.medianSeconds),
      answerP75Seconds: seconds(report.answers.p75Seconds),
      sessionsPerTask: sources.perTask.value === null ? null : round2(sources.perTask.value),
      tasks: sources.perTask.tasks,
    });
    dto.workingByDay = report.workingByDay.map(Math.round);
    dto.blockedByDay = report.blockedByDay.map(Math.round);
    dto.idleByDay = report.idleByDay.map(Math.round);
    dto.waitingByDay = report.waitingByDay.map((day) => ({
      medianSeconds: seconds(day.medianSeconds),
      p75Seconds: seconds(day.p75Seconds),
      answers: day.answers,
    }));
    dto.slowestHour = report.slowestHour
      ? { ...report.slowestHour, medianSeconds: Math.round(report.slowestHour.medianSeconds) }
      : null;
    dto.startsByDay = report.startsByDay;
    dto.agents = report.agents;
    dto.places = report.places;
    dto.hosts = report.hosts.map((host) => ({
      ...host,
      workingSeconds: Math.round(host.workingSeconds),
    }));
    return dto;
  }

  /** One page of the Sessions tab's table; a row's name is its session's or its task's. */
  toSessionBreakdownResponse(
    sources: SessionBreakdownSourcesForResponse,
  ): SessionAnalyticsBreakdownResponseDto {
    const { page } = sources;
    const names = new Map(sources.labels.map((label) => [label.sessionId, label.name]));
    const nameOf = (id: string) =>
      sources.group === 'sessions'
        ? (names.get(id) ?? '')
        : sources.group === 'tasks'
          ? (sources.taskTitles.get(id) ?? '')
          : null;
    return Object.assign(new SessionAnalyticsBreakdownResponseDto(), {
      data: page.rows.map((row) =>
        Object.assign(new SessionAnalyticsBreakdownRowDto(), this.toFigures(row), {
          id: row.id,
          name: nameOf(row.id),
          projectId: row.projectId,
          sessions: row.sessions,
        }),
      ),
      meta: toPageMeta({ count: page.total, page: page.page, limit: page.limit }),
    });
  }

  private toFigures(group: Omit<SessionTabGroup, 'sessions'>): SessionAnalyticsFiguresDto {
    const dto = new SessionAnalyticsFiguresDto();
    dto.durationSeconds = Math.round(group.durationSeconds);
    dto.workingSeconds = seconds(group.workingSeconds);
    dto.blockedSeconds = seconds(group.blockedSeconds);
    dto.restarts = group.restarts;
    dto.pullsFollowed = group.pullsFollowed;
    dto.attendedSeconds = group.attendedSeconds;
    dto.costUsd = group.costUsd === null ? null : round2(group.costUsd);
    return dto;
  }

  private toSource(figures: AnalyticsSourceFigures): AnalyticsSourceFiguresDto {
    return Object.assign(new AnalyticsSourceFiguresDto(), figures, {
      costUsd: cents(figures.costUsd),
      costByDay: figures.costByDay.map(round2),
    });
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
