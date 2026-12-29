import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { analyticsDays, planStatsWeeks } from '@oppenheimer/shared';
import type { SessionAnalyticsReader } from '../../../sessions/database/session-analytics.repository.port';
import { SESSION_ANALYTICS_READER } from '../../../sessions/sessions.di-tokens';
import { WorkTaskLogResolver } from '../../application/work-task-log.resolver';
import type { WorkAnalyticsReader, WorkRange } from '../../database/work-analytics.repository.port';
import { milestonesNamed, sessionMeasures, workReport } from '../../domain/work-analytics.policy';
import type { WorkAnalyticsResponseDto } from '../../dtos/work-analytics.response.dto';
import { WorkAnalyticsResponseMapper } from '../../dtos/work-analytics-response.mapper';
import { WORK_ANALYTICS_READER } from '../../tasks.di-tokens';
import { FindWorkAnalyticsQuery } from './find-work-analytics.query';

/**
 * Composes the Work tab: the log and rows of every task the range touches,
 * walked a batch at a time, and the milestones they name, from this module;
 * and the reader's time and the agents' tokens on the tasks' sessions from the
 * sessions module's analytics read, priced as the AI tab prices them.
 * Computed on read, with no rollups. The open milestones are a page of their
 * own (`GET /plan/analytics/milestones`); this answers only how many there are.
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
    private readonly log: WorkTaskLogResolver,
    private readonly mapper: WorkAnalyticsResponseMapper,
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

    const [
      { events, tasks },
      blockedNow,
      openMilestones,
      retargets,
      measuredFrom,
      attention,
      tokens,
    ] = await Promise.all([
      this.log.read(span),
      this.work.blockedNow(organizationId, projectId),
      this.work.openMilestoneCount(organizationId, projectId),
      this.work.retargets(span),
      this.work.focusLoggedSince(organizationId, range.timeZone),
      this.sessions.attentionByDay(sessionRange),
      this.sessions.tokensByHour(sessionRange),
    ]);

    const sessions = sessionMeasures(attention, tokens);
    // A session is attributed through every task it is on, not only those with Plan activity in the range.
    const sessionLinks = await this.work.tasksOfSessions(organizationId, [...sessions.keys()]);
    const milestones = await this.work.milestones(
      organizationId,
      milestonesNamed(events.values(), retargets, sessionLinks),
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
      sessions,
      sessionLinks,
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
      openMilestones,
      measuredFrom,
      milestones,
      report,
    });
  }
}
