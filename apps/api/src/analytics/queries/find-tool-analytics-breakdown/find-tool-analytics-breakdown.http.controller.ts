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
import { ToolAnalyticsBreakdownResponseDto } from '../../dtos/tool-analytics-breakdown.response.dto';
import { FindToolAnalyticsBreakdownQuery } from './find-tool-analytics-breakdown.query';
import { FindToolAnalyticsBreakdownRequest } from './find-tool-analytics-breakdown.request.dto';

@ApiTags('Analytics')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('analytics')
export class FindToolAnalyticsBreakdownHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('tools/breakdown')
  @Version('1')
  // The agents' tools are the sessions'; the bots' are theirs, which `bots:read` grants.
  @CheckPolicies({ action: 'read', subject: 'Session' }, { action: 'read', subject: 'Bot' })
  @RequireScopes('sessions:read', 'bots:read')
  @ApiOperation({
    summary: 'Every tool called in a range, one page at a time',
    description: `Every tool the agents in sessions and the bots called from \`from\` to \`to\` (included, at most ${ANALYTICS_MAX_DAYS} days) in \`timeZone\`, counted as \`GET /analytics/tools\` counts them: most calls first, then by name and source, so a tool sits on one page only. Each row has its calls, its failures and the calls whose agent reported them, and its calls in the range of the same length before. A bot’s tools are its own, under no MCP server; with \`projectId\` the bots are left out. Every tool is in \`meta.total\`; a page past the end answers the last page.`,
  })
  @ApiQuery({ name: 'from', required: true, type: String, format: 'date', example: '2026-11-05' })
  @ApiQuery({ name: 'to', required: true, type: String, format: 'date', example: '2026-12-04' })
  @ApiQuery({ name: 'timeZone', required: true, type: String, example: 'Europe/Madrid' })
  @ApiQuery({ name: 'projectId', required: false, type: String, format: 'uuid' })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 10 })
  @ApiResponse({ status: 200, type: ToolAnalyticsBreakdownResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid query',
    code: ['TENANT_001', 'VALIDATION_FAILED'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindToolAnalyticsBreakdownRequest,
  ): Promise<ToolAnalyticsBreakdownResponseDto> {
    return this.queryBus.execute(new FindToolAnalyticsBreakdownQuery({ scope, request: query }));
  }
}
