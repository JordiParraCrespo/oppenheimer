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
import type { HostPairingTokenEntity } from '../../domain/pairing/host-pairing-token.entity';
import { HostPairingTokenResponseMapper } from '../../dtos/host-pairing-token-response.mapper';
import { PairingTokenPageResponseDto } from '../../dtos/pairing-token.response.dto';
import { FindPairingTokensPageQuery } from './find-pairing-tokens-page.query';

@ApiTags('Hosts')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('hosts')
export class FindPairingTokensPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: HostPairingTokenResponseMapper,
  ) {}

  @Get('pairing/page')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Host' })
  @RequireScopes('hosts:read')
  @ApiOperation({
    summary: 'The caller’s pairing tokens, a page at a time',
    description:
      'Newest first, spent and revoked ones included, with where each was minted and redeemed from. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: PairingTokenPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: ListPageRequestDto,
  ): Promise<PairingTokenPageResponseDto> {
    const page = await this.queryBus.execute<
      FindPairingTokensPageQuery,
      ListPage<HostPairingTokenEntity>
    >(new FindPairingTokensPageQuery({ scope, page: query }));
    return this.mapper.toPageResponse(page, query.limit);
  }
}
