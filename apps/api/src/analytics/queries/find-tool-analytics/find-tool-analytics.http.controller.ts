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
import { ToolAnalyticsResponseDto } from '../../dtos/tool-analytics.response.dto';
import { FindToolAnalyticsQuery } from './find-tool-analytics.query';
import { FindToolAnalyticsRequest } from './find-tool-analytics.request.dto';

@ApiTags('Analytics')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('analytics')
export class FindToolAnalyticsHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('tools')
  @Version('1')
  // The agents' tools are the sessions'; the bots' are theirs, which `bots:read` grants.
  @CheckPolicies({ action: 'read', subject: 'Session' }, { action: 'read', subject: 'Bot' })
  @RequireScopes('sessions:read', 'bots:read')
  @ApiOperation({
    summary: 'Tool analytics for a range',
    description: `The tools the agents in sessions and the bots called from \`from\` to \`to\` (included, at most ${ANALYTICS_MAX_DAYS} days) in \`timeZone\`: calls and failures per MCP server and per day, split by source, against the range of the same length before it, with the tools that grew most and the ones that failed most often. Every tool, one page at a time, is \`GET /analytics/tools/breakdown\`. A bot’s tools are its own, under no MCP server. A bot has no project, so with \`projectId\` the bots are left out and \`botsLeftOut\` says so.`,
  })
  @ApiQuery({ name: 'from', required: true, type: String, format: 'date', example: '2026-11-05' })
  @ApiQuery({ name: 'to', required: true, type: String, format: 'date', example: '2026-12-04' })
  @ApiQuery({ name: 'timeZone', required: true, type: String, example: 'Europe/Madrid' })
  @ApiQuery({ name: 'projectId', required: false, type: String, format: 'uuid' })
  @ApiResponse({ status: 200, type: ToolAnalyticsResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid query',
    code: ['TENANT_001', 'VALIDATION_FAILED'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindToolAnalyticsRequest,
  ): Promise<ToolAnalyticsResponseDto> {
    return this.queryBus.execute(new FindToolAnalyticsQuery({ scope, range: query }));
  }
}
