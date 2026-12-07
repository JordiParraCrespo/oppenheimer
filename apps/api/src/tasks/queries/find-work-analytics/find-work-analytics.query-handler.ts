import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { analyticsDays, planStatsWeeks, WORK_ANALYTICS_MAX_TASKS } from '@oppenheimer/shared';
import type { SessionAnalyticsReader } from '../../../sessions/database/session-analytics.repository.port';
import { SESSION_ANALYTICS_READER } from '../../../sessions/sessions.di-tokens';
import type { WorkAnalyticsReader, WorkRange } from '../../database/work-analytics.repository.port';
import {
  groupBy,
  paceFrom,
  sessionMeasures,
  type WorkTask,
  workReport,
} from '../../domain/work-analytics.policy';
import type { WorkAnalyticsResponseDto } from '../../dtos/work-analytics.response.dto';
import { WORK_ANALYTICS_READER } from '../../tasks.di-tokens';
import { WorkAnalyticsMapper } from '../../work-analytics.mapper';
import { FindWorkAnalyticsQuery } from './find-work-analytics.query';

/** Milestones read for names and the open ones' progress; a workspace past it is rare. */
const MILESTONES_READ = 500;

/**
 * Composes the Work tab: the tasks' log, rows and milestones from this module,
 * and the reader's time and the agents' tokens on the tasks' sessions from the
 * sessions module's analytics read, priced as the AI tab prices them. Computed
 * on read, with no rollups.
 */
@QueryHandler(FindWorkAnalyticsQuery)
export class FindWorkAnalyticsQueryHandler
  implements IQueryHandler<FindWorkAnalyticsQuery, WorkAnalyticsResponseDto>
{
  constructor(
    @Inject(WORK_ANALYTICS_READER)
    private readonly work: WorkAnalyticsReader,
    @Inject(SESSION_ANALYTICS_READER)
    private readonly sessions: SessionAnalyticsReader,
    private readonly mapper: WorkAnalyticsMapper,
  ) {}

  async execute({ scope, range }: FindWorkAnalyticsQuery): Promise<WorkAnalyticsResponseDto> {
    requireTenant(scope);
    const organizationId = scope.organizationId as string;
    const projectId = range.projectId ?? null;
    const span: WorkRange = {
      organizationId,
      projectId,
      from: range.from,
      to: range.to,
      timeZone: range.timeZone,
    };
    const { from, to, timeZone } = range;
    const sessionRange = { organizationId, userId: scope.userId, from, to, timeZone };

    const [log, blockedNow, milestones, pace, retargets, measuredFrom, attention, tokens] =
      await Promise.all([
        this.work.taskEvents(span, WORK_ANALYTICS_MAX_TASKS),
        this.work.blockedNow(organizationId, projectId),
        this.work.milestones(organizationId, projectId, MILESTONES_READ),
        this.work.completedPerMilestone({ ...span, from: paceFrom(range.to) }),
        this.work.retargets(span),
        this.work.focusLoggedSince(organizationId, range.timeZone),
        this.sessions.attentionByDay(sessionRange),
        this.sessions.tokensByHour(sessionRange),
      ]);

    const events = groupBy(
      log.rows.map((row) => ({ ...row, at: row.occurredAt.getTime() })),
      (row) => row.taskId,
    );
    const ids = [...events.keys()];
    const [taskRows, links] = await Promise.all([
      this.work.tasks(organizationId, ids),
      this.work.sessionsOfTasks(organizationId, ids),
    ]);
    const tasks = new Map<string, WorkTask>(taskRows.map((task) => [task.id, task]));
    const sessionsOfTask = new Map(
      [...groupBy(links, (link) => link.taskId)].map(([id, rows]) => [
        id,
        rows.map((row) => row.sessionId),
      ]),
    );

    const days = analyticsDays(range.from, range.to);
    const weeks = planStatsWeeks(range.from, range.to);
    const report = workReport({
      from: range.from,
      to: range.to,
      days,
      weeks,
      projectId,
      events,
      tasks,
      retargets,
      milestones,
      pace,
      sessions: sessionMeasures(attention, tokens),
      sessionsOfTask,
      measuredFrom,
      blockedNow,
    });
    return this.mapper.toResponse({
      from: range.from,
      to: range.to,
      timeZone: range.timeZone,
      projectId,
      days,
      weeks,
      truncated: log.followed > WORK_ANALYTICS_MAX_TASKS,
      measuredFrom,
      milestones,
      report,
    });
  }
}
