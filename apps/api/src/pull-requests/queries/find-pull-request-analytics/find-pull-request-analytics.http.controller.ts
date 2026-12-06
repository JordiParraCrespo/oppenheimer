import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses } from '@oppenheimer/backend-core';
import { PULL_REQUEST_ANALYTICS_RANGES } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { PullRequestProblemResponses } from '../../decorators/pull-request-problem-responses.decorator';
import { PullRequestAnalyticsResponseDto } from '../../dtos/pull-request-analytics.response.dto';
import { FindPullRequestAnalyticsQuery } from './find-pull-request-analytics.query';
import { FindPullRequestAnalyticsRequest } from './find-pull-request-analytics.request.dto';

@ApiTags('Pull requests')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@PullRequestProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('pulls')
export class FindPullRequestAnalyticsHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('analytics')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'PullRequest' })
  @RequireScopes('pulls:read')
  @ApiOperation({
    summary: 'Pull request analytics',
    description:
      'The watched repositories over a day, a week, a month or a quarter against the period before: created and merged per day, what you reviewed, median waits for review (sessions and people apart) and to merge, the lane mix, and what holds the open pull requests now.',
  })
  @ApiQuery({
    name: 'range',
    required: false,
    enum: PULL_REQUEST_ANALYTICS_RANGES,
    description: 'Default `month`',
  })
  @ApiQuery({
    name: 'timeZone',
    required: false,
    type: String,
    example: 'Europe/Madrid',
    description:
      'The reader’s IANA zone, default `UTC`: `today` runs from its midnight to now, against the whole day before, and is drawn as that one local day.',
  })
  @ApiResponse({ status: 200, type: PullRequestAnalyticsResponseDto })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindPullRequestAnalyticsRequest,
  ): Promise<PullRequestAnalyticsResponseDto> {
    return this.queryBus.execute(
      new FindPullRequestAnalyticsQuery({ scope, range: query.range, timeZone: query.timeZone }),
    );
  }
}
