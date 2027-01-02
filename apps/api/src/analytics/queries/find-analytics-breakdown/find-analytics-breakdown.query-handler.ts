import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { analyticsDays } from '@oppenheimer/shared';
import type { SessionAnalyticsReader } from '../../../sessions/database/session-analytics.repository.port';
import { SESSION_ANALYTICS_READER } from '../../../sessions/sessions.di-tokens';
import type { TaskSessionReader } from '../../../tasks/database/task-session.repository.port';
import { TASK_SESSION_READER } from '../../../tasks/tasks.di-tokens';
import { AnalyticsSourcesResolver } from '../../application/analytics-sources.resolver';
import {
  breakdownPage,
  breakdownRows,
  isPageOfSessions,
} from '../../domain/analytics-breakdown.policy';
import { analyticsPeriod, taskIdsBySession } from '../../domain/analytics-report.policy';
import type { AnalyticsBreakdownResponseDto } from '../../dtos/analytics-breakdown.response.dto';
import { AnalyticsResponseMapper } from '../../dtos/analytics-response.mapper';
import { FindAnalyticsBreakdownQuery } from './find-analytics-breakdown.query';

/**
 * One page of the breakdown: the range's sessions, measured from the same
 * sources as `GET /analytics`, grouped by session, task or project, most
 * attended first. Every session that counted is in the rows and the total;
 * only the page's rows are named. Bots have no session, so they are in none.
 */
@QueryHandler(FindAnalyticsBreakdownQuery)
export class FindAnalyticsBreakdownQueryHandler
  implements IQueryHandler<FindAnalyticsBreakdownQuery, AnalyticsBreakdownResponseDto>
{
  constructor(
    private readonly sources: AnalyticsSourcesResolver,
    @Inject(SESSION_ANALYTICS_READER)
    private readonly sessions: SessionAnalyticsReader,
    @Inject(TASK_SESSION_READER)
    private readonly tasks: TaskSessionReader,
    private readonly mapper: AnalyticsResponseMapper,
  ) {}

  async execute({
    scope,
    request,
  }: FindAnalyticsBreakdownQuery): Promise<AnalyticsBreakdownResponseDto> {
    requireTenant(scope);
    const organizationId = scope.organizationId;
    const { from, to, timeZone, group, page, limit } = request;
    const projectId = request.projectId ?? null;
    const read = await this.sources.read(
      { organizationId, userId: scope.userId, from, to, timeZone },
      false,
    );
    const { sessions } = analyticsPeriod(read, analyticsDays(from, to), projectId);

    const holders =
      group === 'tasks'
        ? await this.tasks.tasksOfSessions(
            organizationId,
            sessions.map((row) => row.sessionId),
          )
        : [];
    const answer = breakdownPage(
      breakdownRows(group, sessions, taskIdsBySession(holders)),
      page,
      limit,
    );
    const labels = isPageOfSessions(group, answer)
      ? await this.sessions.labels(
          organizationId,
          answer.rows.map((row) => row.id),
        )
      : [];
    return this.mapper.toBreakdownResponse({
      group,
      page: answer,
      labels,
      taskTitles: new Map(holders.map((holder) => [holder.taskId, holder.title])),
    });
  }
}
