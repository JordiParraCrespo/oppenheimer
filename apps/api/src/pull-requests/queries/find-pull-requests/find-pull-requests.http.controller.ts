import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import {
  PULL_REQUEST_LANES,
  PULL_REQUEST_QUEUES,
  PULL_REQUESTS_MAX_LIMIT,
  PULL_REQUESTS_PAGE_SIZE,
  PULL_REQUESTS_QUERY_MAX,
} from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { PullRequestProblemResponses } from '../../decorators/pull-request-problem-responses.decorator';
import { PullRequestQueueResponseDto } from '../../dtos/pull-request.response.dto';
import { FindPullRequestsQuery } from './find-pull-requests.query';
import { FindPullRequestsRequest } from './find-pull-requests.request.dto';

@ApiTags('Pull requests')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@PullRequestProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('pulls')
export class FindPullRequestsHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'PullRequest' })
  @RequireScopes('pulls:read')
  @ApiOperation({
    summary: 'The pull request queue',
    description:
      'One page of the open pull requests of the repositories the caller watches, from the stored copy GitHub’s webhooks and a reconciling sync keep current: all of them (`all`), yours and your sessions’ (`mine`), review requests (`requested`) or the rest (`watching`); deepest lane first, then longest wait, each with its lane and what holds it. `syncing` says a watched repository has not been read whole yet, `syncedAt` how fresh the copy is.',
  })
  @ApiQuery({
    name: 'scope',
    required: false,
    enum: PULL_REQUEST_QUEUES,
    description: 'Whose queue, or `all`; default `all`',
  })
  @ApiQuery({
    name: 'lane',
    required: false,
    enum: PULL_REQUEST_LANES,
    description: 'Only this lane; the counts stay the scope’s',
  })
  @ApiQuery({
    name: 'q',
    required: false,
    type: String,
    description: `Text in the title, branch, \`owner/repo\` or author, or the number; at most ${PULL_REQUESTS_QUERY_MAX} characters`,
  })
  @ApiQuery({ name: 'page', required: false, type: Number, description: 'From 1' })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: `Default ${PULL_REQUESTS_PAGE_SIZE}, at most ${PULL_REQUESTS_MAX_LIMIT}`,
  })
  @ApiResponse({ status: 200, type: PullRequestQueueResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid query',
    code: ['PULLS_001', 'VALIDATION_FAILED'],
  })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindPullRequestsRequest,
  ): Promise<PullRequestQueueResponseDto> {
    return this.queryBus.execute(new FindPullRequestsQuery({ scope, filter: query }));
  }
}
