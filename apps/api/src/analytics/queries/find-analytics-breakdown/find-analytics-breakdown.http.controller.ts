import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { ANALYTICS_BREAKDOWN_GROUPS } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { AnalyticsBreakdownResponseDto } from '../../dtos/analytics-breakdown.response.dto';
import { FindAnalyticsBreakdownQuery } from './find-analytics-breakdown.query';
import { FindAnalyticsBreakdownRequest } from './find-analytics-breakdown.request.dto';

@ApiTags('Analytics')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('analytics')
export class FindAnalyticsBreakdownHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('breakdown')
  @Version('1')
  // A task row is named by its title, which `tasks:read` grants.
  @CheckPolicies({ action: 'read', subject: 'Session' }, { action: 'read', subject: 'Task' })
  @RequireScopes('sessions:read', 'tasks:read')
  @ApiOperation({
    summary: 'Where a range went, one page at a time',
    description:
      'Your sessions over a range, measured as `GET /analytics` measures them, grouped by `group` (`sessions`, `tasks` or `projects`), most attended first, then most expensive, then by id. Every session that counted is in the rows and in `meta.total`; a page past the end answers the last page. A session in two tasks counts in both, so task rows are not a split of the total. Bots have no session and are in no row.',
  })
  @ApiQuery({ name: 'from', required: true, type: String, format: 'date', example: '2026-11-05' })
  @ApiQuery({ name: 'to', required: true, type: String, format: 'date', example: '2026-12-04' })
  @ApiQuery({ name: 'timeZone', required: true, type: String, example: 'Europe/Madrid' })
  @ApiQuery({ name: 'projectId', required: false, type: String, format: 'uuid' })
  @ApiQuery({ name: 'group', required: true, enum: ANALYTICS_BREAKDOWN_GROUPS })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 10 })
  @ApiResponse({ status: 200, type: AnalyticsBreakdownResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid query',
    code: ['TENANT_001', 'VALIDATION_FAILED'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindAnalyticsBreakdownRequest,
  ): Promise<AnalyticsBreakdownResponseDto> {
    return this.queryBus.execute(new FindAnalyticsBreakdownQuery({ scope, request: query }));
  }
}
