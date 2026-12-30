import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import type { WorkAnalyticsReader } from '../../database/work-analytics.repository.port';
import { openMilestonesOf } from '../../domain/work-analytics.policy';
import { WorkAnalyticsResponseMapper } from '../../dtos/work-analytics-response.mapper';
import type { WorkMilestonesResponseDto } from '../../dtos/work-milestones.response.dto';
import { WORK_ANALYTICS_READER } from '../../tasks.di-tokens';
import { FindWorkMilestonesQuery } from './find-work-milestones.query';

/**
 * One page of the open milestones: every milestone with work left is ordered
 * and cut in SQL, late ones first, and only the page's rows are read; each is
 * projected at the pace of the four weeks to the range's last day.
 */
@QueryHandler(FindWorkMilestonesQuery)
export class FindWorkMilestonesQueryHandler
  implements IQueryHandler<FindWorkMilestonesQuery, WorkMilestonesResponseDto>
{
  constructor(
    @Inject(WORK_ANALYTICS_READER)
    private readonly work: WorkAnalyticsReader,
    private readonly mapper: WorkAnalyticsResponseMapper,
  ) {}

  async execute({ scope, request }: FindWorkMilestonesQuery): Promise<WorkMilestonesResponseDto> {
    requireTenant(scope);
    const { to, timeZone, page, limit } = request;
    const answer = await this.work.openMilestonePage(
      {
        organizationId: scope.organizationId as string,
        projectId: request.projectId ?? null,
        to,
        timeZone,
      },
      page,
      limit,
    );
    return this.mapper.toMilestonesResponse({
      rows: openMilestonesOf(answer.rows, to),
      total: answer.total,
      page: answer.page,
      limit,
    });
  }
}
