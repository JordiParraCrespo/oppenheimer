import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { ToolSourcesResolver } from '../../application/tool-sources.resolver';
import { breakdownPage } from '../../domain/analytics-breakdown.policy';
import type { ToolAnalyticsBreakdownResponseDto } from '../../dtos/tool-analytics-breakdown.response.dto';
import { ToolAnalyticsResponseMapper } from '../../dtos/tool-analytics-response.mapper';
import { FindToolAnalyticsBreakdownQuery } from './find-tool-analytics-breakdown.query';

/**
 * One page of the Tools page's table: every tool the agents and the bots
 * called in the range, from the same report as the page's figures, most
 * calls first, each against the range before.
 */
@QueryHandler(FindToolAnalyticsBreakdownQuery)
export class FindToolAnalyticsBreakdownQueryHandler
  implements IQueryHandler<FindToolAnalyticsBreakdownQuery, ToolAnalyticsBreakdownResponseDto>
{
  constructor(
    private readonly sources: ToolSourcesResolver,
    private readonly mapper: ToolAnalyticsResponseMapper,
  ) {}

  async execute({
    scope,
    request,
  }: FindToolAnalyticsBreakdownQuery): Promise<ToolAnalyticsBreakdownResponseDto> {
    requireTenant(scope);
    const { from, to, timeZone, page, limit } = request;
    const { report } = await this.sources.read({
      organizationId: scope.organizationId as string,
      userId: scope.userId,
      from,
      to,
      timeZone,
      projectId: request.projectId ?? null,
    });
    return this.mapper.toToolBreakdownResponse(breakdownPage(report.tools, page, limit));
  }
}
