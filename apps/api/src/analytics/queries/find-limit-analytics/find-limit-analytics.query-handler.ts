import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import { analyticsDays } from '@oppenheimer/shared';
import type {
  SessionAnalyticsRange,
  SessionAnalyticsReader,
} from '../../../sessions/database/session-analytics.repository.port';
import { SESSION_ANALYTICS_READER } from '../../../sessions/sessions.di-tokens';
import { limitBucketMs, planLimits } from '../../domain/plan-limits.policy';
import { AnalyticsResponseMapper } from '../../dtos/analytics-response.mapper';
import type { LimitAnalyticsResponseDto } from '../../dtos/limit-analytics.response.dto';
import { FindLimitAnalyticsQuery } from './find-limit-analytics.query';

/**
 * AI's Limits page: the plan's windows from the sessions module's readings,
 * read the way the plan's share reads them. The bots' readings live only on
 * their turns, which a clear deletes, so they are not drawn. Computed on read.
 */
@QueryHandler(FindLimitAnalyticsQuery)
export class FindLimitAnalyticsQueryHandler
  implements IQueryHandler<FindLimitAnalyticsQuery, LimitAnalyticsResponseDto>
{
  constructor(
    @Inject(SESSION_ANALYTICS_READER)
    private readonly sessions: SessionAnalyticsReader,
    private readonly mapper: AnalyticsResponseMapper,
    private readonly clock: Clock,
  ) {}

  async execute({ scope, range }: FindLimitAnalyticsQuery): Promise<LimitAnalyticsResponseDto> {
    requireTenant(scope);
    const span: SessionAnalyticsRange = {
      organizationId: scope.organizationId as string,
      userId: scope.userId,
      from: range.from,
      to: range.to,
      timeZone: range.timeZone,
    };
    const [readings, bounds] = await Promise.all([
      this.sessions.planReadings(span),
      this.sessions.bounds(span),
    ]);
    const days = analyticsDays(range.from, range.to);
    const now = this.clock.now().toEpochMilliseconds();
    return this.mapper.toLimitsResponse({
      range: { from: range.from, to: range.to, timeZone: range.timeZone },
      days,
      now,
      limits: planLimits(readings, { ...bounds, now, bucketMs: limitBucketMs(days.length) }),
    });
  }
}
