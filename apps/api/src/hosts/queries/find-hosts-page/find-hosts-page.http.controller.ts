import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery } from '../../../config/list-page.dto';
import type { HostRead } from '../../application/overview/host-read.resolver';
import { HostPageResponseDto } from '../../dtos/host.response.dto';
import { HostResponseMapper } from '../../dtos/host-response.mapper';
import { FindHostsPageQuery } from './find-hosts-page.query';
import { FindHostsPageRequest } from './find-hosts-page.request.dto';

@ApiTags('Hosts')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('hosts')
export class FindHostsPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: HostResponseMapper,
  ) {}

  @Get('page')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Host' })
  @RequireScopes('hosts:read')
  @ApiOperation({
    summary: 'The hosts the caller can reach, a page at a time',
    description:
      'Newest first: the machines the caller paired, plus any shared with them, each with its status and the sessions running on it. Unpaired hosts are left out unless `include=unpaired`. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiQuery({
    name: 'include',
    required: false,
    enum: ['unpaired'],
    description: 'Add the hosts that were removed.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: HostPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit or a filter is not one it takes, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindHostsPageRequest,
  ): Promise<HostPageResponseDto> {
    const page = await this.queryBus.execute<FindHostsPageQuery, ListPage<HostRead>>(
      new FindHostsPageQuery({ scope, includeUnpaired: query.include === 'unpaired', page: query }),
    );
    return this.mapper.toPageResponse(page, query.limit);
  }
}
