import { Controller, Get, Param, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { PAGINATION } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { CloudAgentRepositoryListing } from '../../application/cloud-agent-provider.port';
import { CloudAgentVendorProblemResponses } from '../../decorators/cloud-agent-problem-responses.decorator';
import { CloudAgentRepositoryPageResponseDto } from '../../dtos/cloud-agent-model.response.dto';
import { CloudAgentRepositoryResponseMapper } from '../../dtos/cloud-agent-repository-response.mapper';
import { CURSOR_REPOSITORIES_TTL_MINUTES } from '../../infrastructure/cursor-cloud-agents.port';
import { FindCloudAgentRepositoriesPageQuery } from './find-cloud-agent-repositories-page.query';
import { FindCloudAgentRepositoriesPageRequest } from './find-cloud-agent-repositories-page.request.dto';

@ApiTags('Cloud agents')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('cloud-agents')
export class FindCloudAgentRepositoriesPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: CloudAgentRepositoryResponseMapper,
  ) {}

  @Get('providers/:provider/repositories/page')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'CloudAgent' })
  @RequireScopes('cloud-agents:read')
  @ApiOperation({
    summary: 'The repositories a vendor can reach for the caller, a page at a time',
    description: `By URL. Asked of the vendor on the caller’s key and kept whole for ${CURSOR_REPOSITORIES_TTL_MINUTES} minutes, so a walk costs it one listing: Cursor allows one a minute. GitHub repositories only.`,
  })
  @ApiParam({ name: 'provider', enum: ['cursor'] })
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
  @ApiResponse({ status: 200, type: CloudAgentRepositoryPageResponseDto })
  @CloudAgentVendorProblemResponses()
  @ApiProblemResponse({ status: 404, description: 'No such provider', code: 'CLOUD_AGENTS_011' })
  @ApiProblemResponse({ status: 400, description: 'Invalid query', code: 'VALIDATION_FAILED' })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Param('provider') provider: string,
    @Query() query: FindCloudAgentRepositoriesPageRequest,
  ): Promise<CloudAgentRepositoryPageResponseDto> {
    const listing = await this.queryBus.execute<
      FindCloudAgentRepositoriesPageQuery,
      CloudAgentRepositoryListing
    >(new FindCloudAgentRepositoriesPageQuery({ scope, provider }));
    return this.mapper.toPageResponse(listing, query);
  }
}
