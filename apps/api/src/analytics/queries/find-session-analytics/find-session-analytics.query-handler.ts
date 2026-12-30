import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { SessionTabSourcesResolver } from '../../application/session-tab-sources.resolver';
import { sessionsPerTask, sessionTabTotals } from '../../domain/session-tab.policy';
import { AnalyticsResponseMapper } from '../../dtos/analytics-response.mapper';
import type { SessionAnalyticsResponseDto } from '../../dtos/session-analytics.response.dto';
import { FindSessionAnalyticsQuery } from './find-session-analytics.query';

/**
 * The Sessions tab's figures over every session that lived in the range: the
 * agents' time and your answers, the starts, where they ran, and the tasks
 * holding them. Its table is `GET /analytics/sessions/breakdown`, read from
 * the same rows.
 */
@QueryHandler(FindSessionAnalyticsQuery)
export class FindSessionAnalyticsQueryHandler
  implements IQueryHandler<FindSessionAnalyticsQuery, SessionAnalyticsResponseDto>
{
  constructor(
    private readonly sources: SessionTabSourcesResolver,
    private readonly mapper: AnalyticsResponseMapper,
  ) {}

  async execute({ scope, range }: FindSessionAnalyticsQuery): Promise<SessionAnalyticsResponseDto> {
    requireTenant(scope);
    const projectId = range.projectId ?? null;
    const { days, report, rows } = await this.sources.read(
      {
        organizationId: scope.organizationId as string,
        userId: scope.userId,
        from: range.from,
        to: range.to,
        timeZone: range.timeZone,
      },
      projectId,
      true,
    );
    return this.mapper.toSessionsResponse({
      range: { from: range.from, to: range.to, timeZone: range.timeZone, projectId },
      days,
      report,
      totals: sessionTabTotals(rows),
      perTask: sessionsPerTask(rows),
    });
  }
}
