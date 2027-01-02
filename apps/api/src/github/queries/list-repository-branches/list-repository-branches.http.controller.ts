import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Query,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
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
import { GithubInstallationResponseMapper } from '../../dtos/github-installation-response.mapper';
import { RepositoryBranchPageResponseDto } from '../../dtos/repository.response.dto';
import type { GithubBranchListing } from '../../infrastructure/github-app.port';
import { ListRepositoryBranchesQuery } from './list-repository-branches.query';
import {
  ApiListRepositoryBranchesQuery,
  ListRepositoryBranchesRequest,
} from './list-repository-branches.request.dto';

type BranchListing = GithubBranchListing;

@ApiTags('GitHub installations')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('installations')
export class ListRepositoryBranchesHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: GithubInstallationResponseMapper,
  ) {}

  @Get(':id/repositories/:githubRepoId/branches')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Installation' })
  @RequireScopes('repositories:read')
  @ApiOperation({
    summary: 'One page of a repository’s branches',
    description:
      'The default branch first, then GitHub’s order. GitHub cannot search a repository’s branches, so the API reads them whole and pages and searches that: the first page with no `q` (a picker opening) is read live, since the branch someone just pushed is the one they are looking for; a search or a later page reuses that read for a minute. Each branch is offered as a base; the working branch is always the session’s.',
  })
  @ApiListRepositoryBranchesQuery()
  @ApiResponse({ status: 200, type: RepositoryBranchPageResponseDto })
  @ApiProblemResponse({
    status: 429,
    description: "GitHub's rate limit was reached; try again after Retry-After",
    code: 'GITHUB_015',
  })
  @ApiProblemResponse({
    status: 404,
    description: 'The installation is not connected, or does not cover that repository',
    code: ['GITHUB_001', 'GITHUB_010'],
  })
  @ApiProblemResponse({
    status: 409,
    description: 'The installation is suspended or no longer installed',
    code: 'GITHUB_008',
  })
  @ApiProblemResponse({
    status: 502,
    description: 'GitHub could not be reached or rejected the request',
    code: 'GITHUB_009',
  })
  @ApiProblemResponse({
    status: 503,
    description: 'The GitHub App is not configured on this server',
    code: 'GITHUB_002',
  })
  @ApiProblemResponse({ status: 400, description: 'Invalid query', code: 'VALIDATION_FAILED' })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('githubRepoId', ParseIntPipe) githubRepoId: number,
    @Query() request: ListRepositoryBranchesRequest,
  ): Promise<RepositoryBranchPageResponseDto> {
    const listing = await this.queryBus.execute<ListRepositoryBranchesQuery, BranchListing>(
      new ListRepositoryBranchesQuery({
        scope,
        installationId: id,
        githubRepoId,
        fresh: !request.q && request.page === 1,
      }),
    );
    return this.mapper.toBranchPage(listing, request);
  }
}
