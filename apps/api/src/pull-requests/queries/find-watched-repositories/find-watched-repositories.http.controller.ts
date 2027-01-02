import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { REPOSITORIES_MAX_LIMIT, REPOSITORIES_PAGE_SIZE } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { PullRequestProblemResponses } from '../../decorators/pull-request-problem-responses.decorator';
import { WatchedRepositoryPageDto } from '../../dtos/pull-request.response.dto';
import { PullRequestResponseMapper } from '../../dtos/pull-request-response.mapper';
import { FindWatchedRepositoriesQuery } from './find-watched-repositories.query';
import type { WatchedRepositoriesPage } from './find-watched-repositories.query-handler';
import { FindWatchedRepositoriesRequest } from './find-watched-repositories.request.dto';

@ApiTags('Pull requests')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@PullRequestProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('pulls')
export class FindWatchedRepositoriesHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: PullRequestResponseMapper,
  ) {}

  @Get('repositories')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'PullRequest' })
  @RequireScopes('pulls:read')
  @ApiOperation({
    summary: 'The repositories the queue can watch',
    description:
      'One page of the repositories the workspace’s installations and the caller’s own tokens reach, by full name, each with whether the caller watches it; narrowed to the watched ones (`watching=true`) or the others, and to a search over the full name. None is watched until they switch it on.',
  })
  @ApiQuery({
    name: 'watching',
    required: false,
    enum: ['true', 'false'],
    description: 'Only the watched repositories, or only the others',
  })
  @ApiQuery({ name: 'q', required: false, type: String, description: 'Text in `owner/repo`' })
  @ApiQuery({ name: 'page', required: false, type: Number, description: 'From 1' })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: `Default ${REPOSITORIES_PAGE_SIZE}, at most ${REPOSITORIES_MAX_LIMIT}`,
  })
  @ApiResponse({ status: 200, type: WatchedRepositoryPageDto })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid query',
    code: ['PULLS_001', 'VALIDATION_FAILED'],
  })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() filter: FindWatchedRepositoriesRequest,
  ): Promise<WatchedRepositoryPageDto> {
    const page = await this.queryBus.execute<FindWatchedRepositoriesQuery, WatchedRepositoriesPage>(
      new FindWatchedRepositoriesQuery({ scope, filter }),
    );
    return this.mapper.toWatchPage(page, filter);
  }
}
