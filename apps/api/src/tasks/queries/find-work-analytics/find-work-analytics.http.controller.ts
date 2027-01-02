import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { WORK_ANALYTICS_MAX_DAYS } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { WorkAnalyticsResponseDto } from '../../dtos/work-analytics.response.dto';
import { FindWorkAnalyticsQuery } from './find-work-analytics.query';
import { FindWorkAnalyticsRequest } from './find-work-analytics.request.dto';

@ApiTags('Tasks')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('plan')
export class FindWorkAnalyticsHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('analytics')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Task' })
  // Its cost and attended time are sums over the tasks' sessions, as Plan's Stats gives with this scope.
  @RequireScopes('sessions:read', 'tasks:read')
  @ApiOperation({
    summary: 'Analytics’ Work tab for a range',
    description: `Tasks completed and created, cycle time (median and p75), reopened, blocked, on time, done by agents and cost per completed task; throughput per day by who completed it; the median wait in To do, Doing and Review per week; open milestones with their projected finish; the To do list as planned per day; and the same by project and milestone. From \`from\` to \`to\` (included, at most ${WORK_ANALYTICS_MAX_DAYS} days) in \`timeZone\`, for the workspace or one project.`,
  })
  @ApiQuery({ name: 'from', required: true, type: String, format: 'date', example: '2026-11-08' })
  @ApiQuery({ name: 'to', required: true, type: String, format: 'date', example: '2026-12-07' })
  @ApiQuery({ name: 'timeZone', required: true, type: String, example: 'Europe/Madrid' })
  @ApiQuery({ name: 'projectId', required: false, type: String, format: 'uuid' })
  @ApiResponse({ status: 200, type: WorkAnalyticsResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid query',
    code: ['TENANT_001', 'VALIDATION_FAILED'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindWorkAnalyticsRequest,
  ): Promise<WorkAnalyticsResponseDto> {
    return this.queryBus.execute(new FindWorkAnalyticsQuery({ scope, range: query }));
  }
}
