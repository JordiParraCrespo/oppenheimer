import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { ANALYTICS_BREAKDOWN_GROUPS, SESSION_ANALYTICS_MAX_DAYS } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { SessionAnalyticsBreakdownResponseDto } from '../../dtos/session-analytics-breakdown.response.dto';
import { FindSessionAnalyticsBreakdownQuery } from './find-session-analytics-breakdown.query';
import { FindSessionAnalyticsBreakdownRequest } from './find-session-analytics-breakdown.request.dto';

@ApiTags('Analytics')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('analytics')
export class FindSessionAnalyticsBreakdownHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('sessions/breakdown')
  @Version('1')
  // A task row is named by its title, which `tasks:read` grants.
  @CheckPolicies({ action: 'read', subject: 'Session' }, { action: 'read', subject: 'Task' })
  @RequireScopes('sessions:read', 'tasks:read')
  @ApiOperation({
    summary: 'The Sessions tab’s table, one page at a time',
    description: `Every session that lived from \`from\` to \`to\` (included, at most ${SESSION_ANALYTICS_MAX_DAYS} days) in \`timeZone\`, measured as \`GET /analytics/sessions\` measures them, grouped by \`group\` (\`sessions\`, \`tasks\` or \`projects\`): the ones that kept agents blocked on you longest first, then the ones working longest, then by id. Each row has its time open, working and blocked, your attended time, its cost at API prices, restarts and the pull requests followed. Every row is in \`meta.total\`; a page past the end answers the last page. A session in two tasks counts in both, so task rows are not a split of the whole.`,
  })
  @ApiQuery({ name: 'from', required: true, type: String, format: 'date', example: '2026-11-05' })
  @ApiQuery({ name: 'to', required: true, type: String, format: 'date', example: '2026-12-04' })
  @ApiQuery({ name: 'timeZone', required: true, type: String, example: 'Europe/Madrid' })
  @ApiQuery({ name: 'projectId', required: false, type: String, format: 'uuid' })
  @ApiQuery({ name: 'group', required: true, enum: ANALYTICS_BREAKDOWN_GROUPS })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 10 })
  @ApiResponse({ status: 200, type: SessionAnalyticsBreakdownResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid query',
    code: ['TENANT_001', 'VALIDATION_FAILED'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindSessionAnalyticsBreakdownRequest,
  ): Promise<SessionAnalyticsBreakdownResponseDto> {
    return this.queryBus.execute(new FindSessionAnalyticsBreakdownQuery({ scope, request: query }));
  }
}
