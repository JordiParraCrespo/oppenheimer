import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { ANALYTICS_MAX_SESSIONS, analyticsDays } from '@oppenheimer/shared';
import type {
  SessionAnalyticsRange,
  SessionAnalyticsReader,
} from '../../../sessions/database/session-analytics.repository.port';
import { sessionActivityReport } from '../../../sessions/domain/session-activity.policy';
import { SESSION_ANALYTICS_READER } from '../../../sessions/sessions.di-tokens';
import type { TaskSessionReader } from '../../../tasks/database/task-session.repository.port';
import { TASK_SESSION_READER } from '../../../tasks/tasks.di-tokens';
import { AnalyticsMapper } from '../../analytics.mapper';
import { analyticsPeriod } from '../../domain/analytics-report.policy';
import {
  rollUpSessionTab,
  sessionsPerTask,
  sessionTabRows,
  sessionTabTotals,
} from '../../domain/session-tab.policy';
import type { SessionAnalyticsResponseDto } from '../../dtos/session-analytics.response.dto';
import { FindSessionAnalyticsQuery } from './find-session-analytics.query';

/**
 * The Sessions tab: the agents' time and your answers from the sessions'
 * logs, your attended time and each session's cost from the same per-session
 * figures the AI tab reads, and the tasks holding them from the tasks module.
 * Computed on read, over at most `ANALYTICS_MAX_SESSIONS` sessions.
 */
@QueryHandler(FindSessionAnalyticsQuery)
export class FindSessionAnalyticsQueryHandler
  implements IQueryHandler<FindSessionAnalyticsQuery, SessionAnalyticsResponseDto>
{
  constructor(
    @Inject(SESSION_ANALYTICS_READER)
    private readonly sessions: SessionAnalyticsReader,
    @Inject(TASK_SESSION_READER)
    private readonly tasks: TaskSessionReader,
    private readonly mapper: AnalyticsMapper,
  ) {}

  async execute({ scope, range }: FindSessionAnalyticsQuery): Promise<SessionAnalyticsResponseDto> {
    requireTenant(scope);
    const organizationId = scope.organizationId as string;
    const span: SessionAnalyticsRange = {
      organizationId,
      userId: scope.userId,
      from: range.from,
      to: range.to,
      timeZone: range.timeZone,
    };
    const projectId = range.projectId ?? null;
    const days = analyticsDays(range.from, range.to);
    const [activity, bounds, attention, tokens] = await Promise.all([
      this.sessions.activity(span, projectId, ANALYTICS_MAX_SESSIONS),
      this.sessions.bounds(span),
      this.sessions.attentionByDay(span),
      this.sessions.tokensByHour(span),
    ]);
    const report = sessionActivityReport(activity.sessions, {
      days,
      timeZone: range.timeZone,
      ...bounds,
      now: Date.now(),
    });
    // Only the per-session time and cost are read from this: no plan share,
    // so no readings and no tools.
    const measured = analyticsPeriod(
      { attention, tokens, tools: [], readings: [], bots: null, ...bounds },
      days,
      projectId,
    ).sessions;

    const sessionIds = report.rows.map((row) => row.sessionId);
    const [labels, holders] = await Promise.all([
      this.sessions.labels(organizationId, sessionIds),
      this.tasks.tasksOfSessions(organizationId, sessionIds),
    ]);
    const taskIdsOf = new Map<string, string[]>();
    for (const holder of holders) {
      taskIdsOf.set(holder.sessionId, [...(taskIdsOf.get(holder.sessionId) ?? []), holder.taskId]);
    }
    const rows = sessionTabRows(report.rows, measured, taskIdsOf);

    return this.mapper.toSessionsResponse({
      range: { from: range.from, to: range.to, timeZone: range.timeZone, projectId },
      days,
      truncated: activity.truncated,
      report,
      rows,
      totals: sessionTabTotals(rows),
      labels,
      perTask: sessionsPerTask(rows),
      projects: rollUpSessionTab(rows, (row) => [row.projectId]),
      tasks: rollUpSessionTab(rows, (row) => row.taskIds),
      taskTitles: new Map(holders.map((holder) => [holder.taskId, holder.title])),
    });
  }
}
