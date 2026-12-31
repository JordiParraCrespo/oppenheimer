import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import type { SessionAnalyticsReader } from '../../../sessions/database/session-analytics.repository.port';
import { SESSION_ANALYTICS_READER } from '../../../sessions/sessions.di-tokens';
import { SessionTabSourcesResolver } from '../../application/session-tab-sources.resolver';
import { breakdownPage, isPageOfSessions } from '../../domain/analytics-breakdown.policy';
import { sessionTabBreakdown } from '../../domain/session-tab.policy';
import { AnalyticsResponseMapper } from '../../dtos/analytics-response.mapper';
import type { SessionAnalyticsBreakdownResponseDto } from '../../dtos/session-analytics-breakdown.response.dto';
import { FindSessionAnalyticsBreakdownQuery } from './find-session-analytics-breakdown.query';

/**
 * One page of the Sessions tab's table: every session that lived in the
 * range, from the same rows as the tab's figures, by session, task or
 * project, the ones that kept agents waiting on you first. Only the page's
 * rows are named.
 */
@QueryHandler(FindSessionAnalyticsBreakdownQuery)
export class FindSessionAnalyticsBreakdownQueryHandler
  implements IQueryHandler<FindSessionAnalyticsBreakdownQuery, SessionAnalyticsBreakdownResponseDto>
{
  constructor(
    private readonly sources: SessionTabSourcesResolver,
    @Inject(SESSION_ANALYTICS_READER)
    private readonly sessions: SessionAnalyticsReader,
    private readonly mapper: AnalyticsResponseMapper,
  ) {}

  async execute({
    scope,
    request,
  }: FindSessionAnalyticsBreakdownQuery): Promise<SessionAnalyticsBreakdownResponseDto> {
    requireTenant(scope);
    const organizationId = scope.organizationId;
    const { from, to, timeZone, group, page, limit } = request;
    const { rows, holders } = await this.sources.read(
      { organizationId, userId: scope.userId, from, to, timeZone },
      request.projectId ?? null,
      group === 'tasks',
    );
    const answer = breakdownPage(sessionTabBreakdown(group, rows), page, limit);
    const labels = isPageOfSessions(group, answer)
      ? await this.sessions.labels(
          organizationId,
          answer.rows.map((row) => row.id),
        )
      : [];
    return this.mapper.toSessionBreakdownResponse({
      group,
      page: answer,
      labels,
      taskTitles: new Map(holders.map((holder) => [holder.taskId, holder.title])),
    });
  }
}
