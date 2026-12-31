import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse, toPageMeta } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { ApiListFilterQueries } from '../../decorators/api-list-filter-queries.decorator';
import type { AutomationPage } from '../../domain/automation-read.types';
import { AutomationPageResponseDto } from '../../dtos/automation-page.response.dto';
import { AutomationResponseMapper } from '../../dtos/automation-response.mapper';
import { FindAutomationsQuery } from './find-automations.query';
import { FindAutomationsRequest } from './find-automations.request.dto';

@ApiTags('Automations')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('automations')
export class FindAutomationsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: AutomationResponseMapper,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Automation' })
  @RequireScopes('automations:read')
  @ApiOperation({
    summary: 'List the workspace’s automations',
    description:
      'One page, oldest first, narrowed to a project, a status, a trigger source and a search over the automation’s and its project’s names. Each carries its status (running while a run is live), its next run, its run count over the last 30 days and its last six runs. `counts` is what each status would hold under the other filters; `facets` the projects and trigger sources some live automation has.',
  })
  @ApiListFilterQueries('projectId', 'One project’s automations')
  @ApiResponse({ status: 200, type: AutomationPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'A filter is not one it takes, or `page` or `limit` is out of bounds',
    code: 'VALIDATION_FAILED',
  })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindAutomationsRequest,
  ): Promise<AutomationPageResponseDto> {
    const { page, limit, projectId, status, trigger, q } = query;
    const listing = await this.queryBus.execute<FindAutomationsQuery, AutomationPage>(
      new FindAutomationsQuery({ scope, filter: { projectId, status, trigger, q }, page, limit }),
    );
    return {
      data: listing.automations.map((automation) =>
        this.mapper.toResponse(automation, scope.userId, listing.digests.get(automation.id)),
      ),
      meta: toPageMeta({ count: listing.total, page, limit }),
      counts: listing.counts,
      facets: listing.facets,
    };
  }
}
