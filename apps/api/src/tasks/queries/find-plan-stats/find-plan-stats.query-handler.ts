import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { SafeMath } from '@oppenheimer/math';
import { planStatsWeeks, previousPlanStatsPeriod } from '@oppenheimer/shared';
import { CostTally } from '@oppenheimer/shared/pricing';
import type { SessionUsageReader } from '../../../sessions/database/session-usage.repository.port';
import { sumCosts } from '../../../sessions/domain/usage/session-cost.policy';
import { SESSION_USAGE_READER } from '../../../sessions/sessions.di-tokens';
import type {
  PlanEventRangeInput,
  PlanEventRepositoryPort,
} from '../../database/plan-event.repository.port';
import type { PlanUsageWeek } from '../../domain/plan-usage.types';
import type { PlanStatsResponseDto } from '../../dtos/plan-stats.response.dto';
import { PlanStatsResponseMapper } from '../../dtos/plan-stats-response.mapper';
import { PLAN_EVENT_REPOSITORY } from '../../tasks.di-tokens';
import { FindPlanStatsQuery } from './find-plan-stats.query';

/**
 * Composes Stats from the sources that own its rows: tasks from
 * Plan's event log, tokens and cost from the sessions module's usage. Pull
 * requests are not counted yet (decided: Stats ships without them first).
 */
@QueryHandler(FindPlanStatsQuery)
export class FindPlanStatsQueryHandler
  implements IQueryHandler<FindPlanStatsQuery, PlanStatsResponseDto>
{
  constructor(
    @Inject(PLAN_EVENT_REPOSITORY)
    private readonly events: PlanEventRepositoryPort,
    @Inject(SESSION_USAGE_READER)
    private readonly sessionUsage: SessionUsageReader,
    private readonly mapper: PlanStatsResponseMapper,
  ) {}

  async execute({ scope, period }: FindPlanStatsQuery): Promise<PlanStatsResponseDto> {
    requireTenant(scope);
    const range = (from: string, to: string): PlanEventRangeInput => ({
      organizationId: scope.organizationId as string,
      projectId: period.projectId,
      from,
      to,
      timeZone: period.timeZone,
    });
    const previous = period.compare ? previousPlanStatsPeriod(period.from, period.to) : null;
    const [counts, usage, previousCounts, previousUsage] = await Promise.all([
      this.events.weeklyTaskCounts(range(period.from, period.to)),
      this.usage(range(period.from, period.to)),
      previous ? this.events.weeklyTaskCounts(range(previous.from, previous.to)) : [],
      previous ? this.usage(range(previous.from, previous.to)) : null,
    ]);
    return this.mapper.toResponse({
      from: period.from,
      to: period.to,
      timeZone: period.timeZone,
      weeks: planStatsWeeks(period.from, period.to),
      counts,
      usage,
      previous: previous ? { ...previous, counts: previousCounts, usage: previousUsage } : null,
    });
  }

  /**
   * Tokens and cost of the turns that ended in the range. A turn's cost is
   * what its agent reported (headless turns do), or else the price table's for
   * its tokens (`CostTally`), so Stats and Analytics price a turn alike; tokens of
   * a model with no price add nothing.
   */
  private async usage(range: PlanEventRangeInput): Promise<PlanUsageWeek[]> {
    const weeks = await this.sessionUsage.weeklyUsage(range);
    return weeks
      .filter(
        (week) =>
          week.inputTokens + week.outputTokens > 0 || SafeMath.compare(week.costUsd, '0') > 0,
      )
      .map(({ unreported, ...week }) => {
        const priced = new CostTally();
        priced.add(week.model, unreported);
        return { ...week, costUsd: sumCosts([week.costUsd, priced.usdDecimal() ?? '0']) };
      });
  }
}
