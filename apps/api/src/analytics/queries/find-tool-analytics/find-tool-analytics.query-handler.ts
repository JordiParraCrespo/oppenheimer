import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { ToolSourcesResolver } from '../../application/tool-sources.resolver';
import type { ToolAnalyticsResponseDto } from '../../dtos/tool-analytics.response.dto';
import { ToolAnalyticsResponseMapper } from '../../dtos/tool-analytics-response.mapper';
import { FindToolAnalyticsQuery } from './find-tool-analytics.query';

/**
 * AI's Tools page: the agents' and the bots' tool calls per day, this range
 * against the one before, with the tools that grew and the ones that failed
 * most ranked over every tool. Every tool, one page at a time, is
 * `GET /analytics/tools/breakdown`. Computed on read.
 */
@QueryHandler(FindToolAnalyticsQuery)
export class FindToolAnalyticsQueryHandler
  implements IQueryHandler<FindToolAnalyticsQuery, ToolAnalyticsResponseDto>
{
  constructor(
    private readonly sources: ToolSourcesResolver,
    private readonly mapper: ToolAnalyticsResponseMapper,
  ) {}

  async execute({ scope, range }: FindToolAnalyticsQuery): Promise<ToolAnalyticsResponseDto> {
    requireTenant(scope);
    const projectId = range.projectId ?? null;
    const read = await this.sources.read({
      organizationId: scope.organizationId as string,
      userId: scope.userId,
      from: range.from,
      to: range.to,
      timeZone: range.timeZone,
      projectId,
    });
    return this.mapper.toToolsResponse({
      range: { from: range.from, to: range.to, timeZone: range.timeZone, projectId },
      ...read,
    });
  }
}
