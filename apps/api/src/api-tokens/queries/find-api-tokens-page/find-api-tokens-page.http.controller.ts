import { Controller, Get, Query, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { API_TOKEN_LIST_STATES, type UserId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery } from '../../../config/list-page.dto';
import type { ApiTokenEntity } from '../../domain/api-token.entity';
import { ApiTokenPageResponseDto } from '../../dtos/api-token.response.dto';
import { ApiTokenResponseMapper } from '../../dtos/api-tokens-response.mapper';
import { FindApiTokensPageQuery } from './find-api-tokens-page.query';
import { FindApiTokensPageRequest } from './find-api-tokens-page.request.dto';

@ApiTags('API tokens')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('tokens')
export class FindApiTokensPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: ApiTokenResponseMapper,
  ) {}

  @Get('page')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'ApiToken' })
  @RequireScopes('tokens:read')
  @ApiOperation({
    summary: 'The caller’s API tokens, a page at a time',
    description:
      'Newest first, revoked and expired ones included and none cut off; `state` keeps one kind. Secrets are never returned. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiQuery({
    name: 'state',
    required: false,
    enum: API_TOKEN_LIST_STATES,
    description: '`usable`: still authenticates. `spent`: revoked or expired. Both unless asked.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: ApiTokenPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentUser('id') userId: UserId,
    @Query() query: FindApiTokensPageRequest,
  ): Promise<ApiTokenPageResponseDto> {
    const page = await this.queryBus.execute<FindApiTokensPageQuery, ListPage<ApiTokenEntity>>(
      new FindApiTokensPageQuery({ userId, state: query.state, page: query }),
    );
    return this.mapper.toPageResponse(page, query.limit);
  }
}
