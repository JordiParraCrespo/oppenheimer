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
import { LimitAnalyticsResponseDto } from '../../dtos/limit-analytics.response.dto';
import { FindLimitAnalyticsQuery } from './find-limit-analytics.query';
import { FindLimitAnalyticsRequest } from './find-limit-analytics.request.dto';

@ApiTags('Analytics')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('analytics')
export class FindLimitAnalyticsHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('limits')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Session' })
  @RequireScopes('sessions:read')
  @ApiOperation({
    summary: 'Plan limit analytics for a range',
    description: `The plan’s weekly and 5-hour windows from \`from\` to \`to\` (included, at most ${ANALYTICS_MAX_DAYS} days) in \`timeZone\`, as the sessions’ agents reported them: each account’s use over the range with its resets, how many windows reached 100%, and this week’s pace with the time it runs out at that pace. A window is an account’s, not a project’s, so it takes no project; the bots’ readings are not kept, so they are not in it.`,
  })
  @ApiQuery({ name: 'from', required: true, type: String, format: 'date', example: '2026-11-05' })
  @ApiQuery({ name: 'to', required: true, type: String, format: 'date', example: '2026-12-04' })
  @ApiQuery({ name: 'timeZone', required: true, type: String, example: 'Europe/Madrid' })
  @ApiResponse({ status: 200, type: LimitAnalyticsResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid query',
    code: ['TENANT_001', 'VALIDATION_FAILED'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindLimitAnalyticsRequest,
  ): Promise<LimitAnalyticsResponseDto> {
    return this.queryBus.execute(new FindLimitAnalyticsQuery({ scope, range: query }));
  }
}
