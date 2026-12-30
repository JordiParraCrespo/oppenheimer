import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { analyticsDays, previousPlanStatsPeriod } from '@oppenheimer/shared';
import type { SessionAnalyticsRange } from '../../../sessions/database/session-analytics.repository.port';
import { AnalyticsSourcesResolver } from '../../application/analytics-sources.resolver';
import { analyticsPeriod } from '../../domain/analytics-report.policy';
import type { AnalyticsResponseDto } from '../../dtos/analytics.response.dto';
import { AnalyticsResponseMapper } from '../../dtos/analytics-response.mapper';
import { FindAnalyticsQuery } from './find-analytics.query';

/**
 * Analytics' totals for a range, from the modules that own its rows: the
 * sessions' time, tokens, tools and plan readings, and the bots' spend from
 * their ledger. A bot has no project, so a project's read leaves the bots
 * out. Computed on read, with no rollups of its own. Where the range went,
 * session by session, is `GET /analytics/breakdown`, one page at a time.
 */
@QueryHandler(FindAnalyticsQuery)
export class FindAnalyticsQueryHandler
  implements IQueryHandler<FindAnalyticsQuery, AnalyticsResponseDto>
{
  constructor(
    private readonly sources: AnalyticsSourcesResolver,
    private readonly mapper: AnalyticsResponseMapper,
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
    const withBots = projectId === null;
    const before = range.compare ? previousPlanStatsPeriod(range.from, range.to) : null;
    const [current, previous] = await Promise.all([
      this.sources.read(span(range.from, range.to), withBots),
      before ? this.sources.read(span(before.from, before.to), withBots) : null,
    ]);
    const days = analyticsDays(range.from, range.to);
    const period = analyticsPeriod(current, days, projectId);
    const previousPeriod =
      previous && before
        ? analyticsPeriod(previous, analyticsDays(before.from, before.to), projectId)
        : null;

    return this.mapper.toResponse({
      range: { from: range.from, to: range.to, timeZone: range.timeZone, projectId },
      botsLeftOut: !withBots,
      days,
      period,
      previous: previousPeriod && before ? { ...before, period: previousPeriod } : null,
    });
  }
}
