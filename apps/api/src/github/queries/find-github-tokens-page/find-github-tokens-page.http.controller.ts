import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery, ListPageRequestDto } from '../../../config/list-page.dto';
import { GithubTokenProblemResponses } from '../../decorators/github-token-problem-responses.decorator';
import { GithubTokenPageResponseDto } from '../../dtos/github-token.response.dto';
import { GithubTokenResponseMapper } from '../../dtos/github-token-response.mapper';
import { FindGithubTokensPageQuery, type ListedGithubToken } from './find-github-tokens-page.query';

@ApiTags('GitHub tokens')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@GithubTokenProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('github/tokens')
export class FindGithubTokensPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: GithubTokenResponseMapper,
  ) {}

  @Get('page')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'PullRequest' })
  @RequireScopes('pulls:read')
  @ApiOperation({
    summary: 'Your own GitHub tokens, a page at a time',
    description:
      'Oldest first, with what each opens. A token’s secret is never answered. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: GithubTokenPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: ListPageRequestDto,
  ): Promise<GithubTokenPageResponseDto> {
    const page = await this.queryBus.execute<
      FindGithubTokensPageQuery,
      ListPage<ListedGithubToken>
    >(new FindGithubTokensPageQuery({ userId: scope.userId, page: query }));
    return this.mapper.toPageResponse(page, query.limit);
  }
}
