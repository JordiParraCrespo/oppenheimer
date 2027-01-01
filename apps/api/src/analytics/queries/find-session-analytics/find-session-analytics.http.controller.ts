import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { SESSION_ANALYTICS_MAX_DAYS } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { SessionAnalyticsResponseDto } from '../../dtos/session-analytics.response.dto';
import { FindSessionAnalyticsQuery } from './find-session-analytics.query';
import { FindSessionAnalyticsRequest } from './find-session-analytics.request.dto';

@ApiTags('Analytics')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('analytics')
export class FindSessionAnalyticsHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('sessions')
  @Version('1')
  // Its totals count the tasks holding the sessions, which `tasks:read` grants.
  @CheckPolicies({ action: 'read', subject: 'Session' }, { action: 'read', subject: 'Task' })
  @RequireScopes('sessions:read', 'tasks:read')
  @ApiOperation({
    summary: 'Session analytics for a range',
    description: `What the sessions did from \`from\` to \`to\` (included, at most ${SESSION_ANALYTICS_MAX_DAYS} days) in \`timeZone\`, for the workspace or one project: the agents’ working, waiting-on-you and idle time per day from their observed states, how long you took to answer a blocked agent (median and p75, per day, and the slowest hour), starts by origin and agent with the failed ones, restarts, where they ran, the pull requests they followed and how many sessions each task took, over every session that lived in the range. The same sessions by session, task or project, one page at a time, are \`GET /analytics/sessions/breakdown\`.`,
  })
  @ApiQuery({ name: 'from', required: true, type: String, format: 'date', example: '2026-11-05' })
  @ApiQuery({ name: 'to', required: true, type: String, format: 'date', example: '2026-12-04' })
  @ApiQuery({ name: 'timeZone', required: true, type: String, example: 'Europe/Madrid' })
  @ApiQuery({ name: 'projectId', required: false, type: String, format: 'uuid' })
  @ApiResponse({ status: 200, type: SessionAnalyticsResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid query',
    code: ['TENANT_001', 'VALIDATION_FAILED'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindSessionAnalyticsRequest,
  ): Promise<SessionAnalyticsResponseDto> {
    return this.queryBus.execute(new FindSessionAnalyticsQuery({ scope, range: query }));
  }
}
