import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { ANALYTICS_MAX_DAYS } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { AnalyticsResponseDto } from '../../dtos/analytics.response.dto';
import { FindAnalyticsQuery } from './find-analytics.query';
import { FindAnalyticsRequest } from './find-analytics.request.dto';

@ApiTags('Analytics')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('analytics')
export class FindAnalyticsHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  @Version('1')
  // Its totals hold the bots' spend, which `bots:read` grants.
  @CheckPolicies({ action: 'read', subject: 'Session' }, { action: 'read', subject: 'Bot' })
  @RequireScopes('sessions:read', 'bots:read')
  @ApiOperation({
    summary: 'Analytics for a range',
    description: `Your open and attended time on sessions, the agents’ and the bots’ tokens and their cost at API prices, the plan’s share, models and tools, by day from \`from\` to \`to\` (included, at most ${ANALYTICS_MAX_DAYS} days) in \`timeZone\`, for the workspace or one project. Where it went, by session, task or project, is \`GET /analytics/breakdown\`. Every spend total is split by source (\`bySource\`: sessions, bots); a bot has no project, so with \`projectId\` the bots are left out and \`botsLeftOut\` says so. With \`compare=true\`, also the totals of the range of the same length before it.`,
  })
  @ApiQuery({ name: 'from', required: true, type: String, format: 'date', example: '2026-11-05' })
  @ApiQuery({ name: 'to', required: true, type: String, format: 'date', example: '2026-12-04' })
  @ApiQuery({ name: 'timeZone', required: true, type: String, example: 'Europe/Madrid' })
  @ApiQuery({ name: 'projectId', required: false, type: String, format: 'uuid' })
  @ApiQuery({ name: 'compare', required: false, enum: ['true', 'false'] })
  @ApiResponse({ status: 200, type: AnalyticsResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid query',
    code: ['TENANT_001', 'VALIDATION_FAILED'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindAnalyticsRequest,
  ): Promise<AnalyticsResponseDto> {
    return this.queryBus.execute(new FindAnalyticsQuery({ scope, range: query }));
  }
}
