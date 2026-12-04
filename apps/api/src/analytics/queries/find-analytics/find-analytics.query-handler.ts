import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import {
  ANALYTICS_MAX_SESSIONS,
  analyticsDays,
  previousPlanStatsPeriod,
} from '@oppenheimer/shared';
import type {
  SessionAnalyticsRange,
  SessionAnalyticsReader,
} from '../../../sessions/database/session-analytics.repository.port';
import { SESSION_ANALYTICS_READER } from '../../../sessions/sessions.di-tokens';
import type { TaskSessionReader } from '../../../tasks/database/task-session.repository.port';
import { TASK_SESSION_READER } from '../../../tasks/tasks.di-tokens';
import { AnalyticsMapper } from '../../analytics.mapper';
import {
  type AnalyticsSources,
  analyticsPeriod,
  rollUp,
} from '../../domain/analytics-report.policy';
import type { AnalyticsResponseDto } from '../../dtos/analytics.response.dto';
import { FindAnalyticsQuery } from './find-analytics.query';

/**
 * Composes Analytics from the modules that own its rows: time, tokens, tools
 * and the plan's readings from the sessions module, which tasks hold a session
 * from the tasks module. Computed on read, with no rollups of its own.
 */
@QueryHandler(FindAnalyticsQuery)
export class FindAnalyticsQueryHandler
  implements IQueryHandler<FindAnalyticsQuery, AnalyticsResponseDto>
{
  constructor(
    @Inject(SESSION_ANALYTICS_READER)
    private readonly sessions: SessionAnalyticsReader,
    @Inject(TASK_SESSION_READER)
    private readonly tasks: TaskSessionReader,
    private readonly mapper: AnalyticsMapper,
  ) {}

  async execute({ scope, range }: FindAnalyticsQuery): Promise<AnalyticsResponseDto> {
    requireTenant(scope);
    const organizationId = scope.organizationId as string;
    const span = (from: string, to: string): SessionAnalyticsRange => ({
      organizationId,
      userId: scope.userId,
      from,
      to,
      timeZone: range.timeZone,
    });
    const projectId = range.projectId ?? null;
    const before = range.compare ? previousPlanStatsPeriod(range.from, range.to) : null;
    const [current, previous] = await Promise.all([
      this.read(span(range.from, range.to)),
      before ? this.read(span(before.from, before.to)) : null,
    ]);
    const days = analyticsDays(range.from, range.to);
    const period = analyticsPeriod(current, days, projectId);
    const previousPeriod =
      previous && before
        ? analyticsPeriod(previous, analyticsDays(before.from, before.to), projectId)
        : null;

    const listed = period.sessions.slice(0, ANALYTICS_MAX_SESSIONS);
    const [labels, holders] = await Promise.all([
      this.sessions.labels(
        organizationId,
        listed.map((row) => row.sessionId),
      ),
      this.tasks.tasksOfSessions(
        organizationId,
        period.sessions.map((row) => row.sessionId),
      ),
    ]);
    const taskIdsOf = new Map<string, string[]>();
    for (const holder of holders) {
      taskIdsOf.set(holder.sessionId, [...(taskIdsOf.get(holder.sessionId) ?? []), holder.taskId]);
    }

    return this.mapper.toResponse({
      range: { from: range.from, to: range.to, timeZone: range.timeZone, projectId },
      days,
      period,
      listed,
      truncated: period.sessions.length > listed.length,
      labels,
      taskIdsOf,
      projects: rollUp(period.sessions, (row) => [row.projectId]),
      tasks: rollUp(period.sessions, (row) => taskIdsOf.get(row.sessionId) ?? []),
      taskTitles: new Map(holders.map((holder) => [holder.taskId, holder.title])),
      previous: previousPeriod && before ? { ...before, period: previousPeriod } : null,
    });
  }

  private async read(range: SessionAnalyticsRange): Promise<AnalyticsSources> {
    const [attention, tokens, tools, readings, bounds] = await Promise.all([
      this.sessions.attentionByDay(range),
      this.sessions.tokensByHour(range),
      this.sessions.toolTotals(range),
      this.sessions.planReadings(range),
      this.sessions.bounds(range),
    ]);
    return { attention, tokens, tools, readings, ...bounds };
  }
}
