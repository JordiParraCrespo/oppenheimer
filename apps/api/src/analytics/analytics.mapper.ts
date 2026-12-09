import { Injectable } from '@nestjs/common';
import type { SessionLabel } from '../sessions/database/session-analytics.repository.port';
import type { SessionActivityReport } from '../sessions/domain/session-activity.policy';
import type {
  AnalyticsPeriod,
  AnalyticsSessionRow,
  AnalyticsSourceFigures,
  AnalyticsTotals,
} from './domain/analytics-report.policy';
import type { PlanLimits } from './domain/plan-limits.policy';
import type {
  SessionTabGroup,
  SessionTabRow,
  sessionsPerTask,
  sessionTabTotals,
} from './domain/session-tab.policy';
import type { ToolReport } from './domain/tool-analytics.policy';
import {
  AnalyticsProjectDto,
  AnalyticsResponseDto,
  AnalyticsSessionDto,
  AnalyticsSourceFiguresDto,
  AnalyticsTaskDto,
  AnalyticsTotalsDto,
} from './dtos/analytics.response.dto';
import { LimitAnalyticsResponseDto } from './dtos/limit-analytics.response.dto';
import {
  SessionAnalyticsFiguresDto,
  SessionAnalyticsResponseDto,
  type SessionAnalyticsSessionDto,
  SessionAnalyticsTotalsDto,
} from './dtos/session-analytics.response.dto';
import { ToolAnalyticsResponseDto } from './dtos/tool-analytics.response.dto';

export interface AnalyticsSourcesForResponse {
  range: { from: string; to: string; timeZone: string; projectId: string | null };
  botsLeftOut: boolean;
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
  truncated: boolean;
  report: SessionActivityReport;
  rows: readonly SessionTabRow[];
  totals: ReturnType<typeof sessionTabTotals>;
  labels: readonly SessionLabel[];
  perTask: ReturnType<typeof sessionsPerTask>;
  projects: ReadonlyMap<string, SessionTabGroup>;
  tasks: ReadonlyMap<string, SessionTabGroup>;
  taskTitles: ReadonlyMap<string, string>;
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const round4 = (value: number) => Math.round(value * 10_000) / 10_000;
const cents = (value: number | null) => (value === null ? null : round2(value));
const seconds = (value: number | null) => (value === null ? null : Math.round(value));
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
    dto.truncated = sources.truncated;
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
    const names = new Map(sources.labels.map((label) => [label.sessionId, label.name]));
    dto.sessions = sources.rows.map(
      (row): SessionAnalyticsSessionDto =>
        Object.assign(this.toFigures({ ...row, pullsFollowed: row.pulls.length }), {
          sessionId: row.sessionId,
          name: names.get(row.sessionId) ?? '',
          projectId: row.projectId,
          hostId: row.hostId,
          agent: row.agent,
          place: row.place,
          origin: row.origin,
          taskIds: row.taskIds,
          failedStarts: row.failedStarts,
        }),
    );
    dto.projects = [...sources.projects].map(([projectId, group]) =>
      Object.assign(this.toFigures(group), { projectId, sessions: group.sessions }),
    );
    dto.tasks = [...sources.tasks].map(([taskId, group]) =>
      Object.assign(this.toFigures(group), {
        taskId,
        title: sources.taskTitles.get(taskId) ?? '',
        sessions: group.sessions,
      }),
    );
    return dto;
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
