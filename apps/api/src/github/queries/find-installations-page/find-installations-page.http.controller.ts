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
import type { GithubInstallationEntity } from '../../domain/github-installation.entity';
import { GithubInstallationResponseMapper } from '../../dtos/github-installation-response.mapper';
import { InstallationPageResponseDto } from '../../dtos/installation.response.dto';
import { FindInstallationsPageQuery } from './find-installations-page.query';

@ApiTags('GitHub installations')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('installations')
export class FindInstallationsPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: GithubInstallationResponseMapper,
  ) {}

  @Get('page')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Installation' })
  @RequireScopes('repositories:read')
  @ApiOperation({
    summary: 'The workspace’s connected GitHub installations, a page at a time',
    description:
      'A read of the workspace’s own rows, not of GitHub, newest first. `meta.total` of 0 is “connect GitHub”. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: InstallationPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: ListPageRequestDto,
  ): Promise<InstallationPageResponseDto> {
    const page = await this.queryBus.execute<
      FindInstallationsPageQuery,
      ListPage<GithubInstallationEntity>
    >(new FindInstallationsPageQuery({ scope, page: query }));
    return this.mapper.toPageResponse(page, query.limit);
  }
}
