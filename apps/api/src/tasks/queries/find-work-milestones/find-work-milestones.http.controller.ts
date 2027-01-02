import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { WORK_MILESTONES_MAX_LIMIT, WORK_MILESTONES_PAGE_SIZE } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { WorkMilestonesResponseDto } from '../../dtos/work-milestones.response.dto';
import { FindWorkMilestonesQuery } from './find-work-milestones.query';
import { FindWorkMilestonesRequest } from './find-work-milestones.request.dto';

@ApiTags('Tasks')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('plan')
export class FindWorkMilestonesHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('analytics/milestones')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Task' })
  // The same as the Work tab it is a panel of.
  @RequireScopes('sessions:read', 'tasks:read')
  @ApiOperation({
    summary: 'Analytics’ Work tab: the open milestones, one page at a time',
    description:
      'Every milestone of the workspace (or of `projectId`) with tasks not all done, each with its tasks done and in all, its target, and when it finishes at the pace of the four weeks to `to`. Late ones first (projected past their target, or the target passed with no pace), then by target date (none last), name and id, so a milestone sits on one page only. `meta.total` counts them all; a page past the end answers the last page.',
  })
  @ApiQuery({ name: 'from', required: true, type: String, format: 'date', example: '2026-11-08' })
  @ApiQuery({ name: 'to', required: true, type: String, format: 'date', example: '2026-12-07' })
  @ApiQuery({ name: 'timeZone', required: true, type: String, example: 'Europe/Madrid' })
  @ApiQuery({ name: 'projectId', required: false, type: String, format: 'uuid' })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    example: WORK_MILESTONES_PAGE_SIZE,
    description: `At most ${WORK_MILESTONES_MAX_LIMIT}.`,
  })
  @ApiResponse({ status: 200, type: WorkMilestonesResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid query',
    code: ['TENANT_001', 'VALIDATION_FAILED'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindWorkMilestonesRequest,
  ): Promise<WorkMilestonesResponseDto> {
    return this.queryBus.execute(new FindWorkMilestonesQuery({ scope, request: query }));
  }
}
