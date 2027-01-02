import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { PAGINATION } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { GithubTokenProblemResponses } from '../../decorators/github-token-problem-responses.decorator';
import type { TokenRepository } from '../../domain/github-token.types';
import { GithubTokenReadsPageResponseDto } from '../../dtos/github-token.response.dto';
import { GithubTokenResponseMapper } from '../../dtos/github-token-response.mapper';
import type { GithubListRead } from '../../infrastructure/github-app.port';
import { FindGithubTokenReadsPageQuery } from './find-github-token-reads-page.query';
import { FindGithubTokenReadsPageRequest } from './find-github-token-reads-page.request.dto';

@ApiTags('GitHub tokens')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@GithubTokenProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('github/tokens')
export class FindGithubTokenReadsPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: GithubTokenResponseMapper,
  ) {}

  @Get('repositories/page')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'PullRequest' })
  @RequireScopes('pulls:read')
  @ApiOperation({
    summary: 'Which of your tokens reads each repository, a page at a time',
    description:
      'Every repository your tokens open, by name, with the token that reads it now: the one you pinned, else the one that opens the fewest repositories. A repository the GitHub App also covers is read through the App instead.',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description: '1-based; 1 unless asked.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: `Repositories per page: ${PAGINATION.DEFAULT_LIMIT} unless asked, at most ${PAGINATION.MAX_LIMIT}.`,
  })
  @ApiResponse({ status: 200, type: GithubTokenReadsPageResponseDto })
  @ApiProblemResponse({ status: 400, description: 'Invalid query', code: 'VALIDATION_FAILED' })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindGithubTokenReadsPageRequest,
  ): Promise<GithubTokenReadsPageResponseDto> {
    const repositories = await this.queryBus.execute<
      FindGithubTokenReadsPageQuery,
      GithubListRead<TokenRepository>
    >(new FindGithubTokenReadsPageQuery({ userId: scope.userId }));
    return this.mapper.toReadsPage(repositories, query);
  }
}
