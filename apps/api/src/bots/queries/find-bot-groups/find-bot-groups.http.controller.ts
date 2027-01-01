import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { BOTS_PAGE_SIZE, BOTS_QUERY_MAX, PAGINATION } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { BotGroupEntity } from '../../domain/sidebar/bot-group.entity';
import { BotGroupResponseMapper } from '../../dtos/bot-group-response.mapper';
import { BotGroupPageResponseDto } from '../../dtos/bot-page.response.dto';
import { FindBotGroupsQuery } from './find-bot-groups.query';
import { FindBotGroupsRequest } from './find-bot-groups.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bot-groups')
export class FindBotGroupsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotGroupResponseMapper,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: 'One page of the sidebar’s bot groups',
    description: 'In sidebar order.',
  })
  @ApiQuery({
    name: 'q',
    required: false,
    type: String,
    description: `Only the groups whose name holds this, case-insensitive and literally (\`%\` and \`_\` match themselves). At most ${BOTS_QUERY_MAX} characters.`,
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
    description: `Groups per page: ${BOTS_PAGE_SIZE} unless asked, at most ${PAGINATION.MAX_LIMIT}.`,
  })
  @ApiResponse({ status: 200, type: BotGroupPageResponseDto })
  @ApiProblemResponse({ status: 400, description: 'Invalid query', code: 'VALIDATION_FAILED' })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindBotGroupsRequest,
  ): Promise<BotGroupPageResponseDto> {
    const { q, page, limit } = query;
    const found = await this.queryBus.execute<
      FindBotGroupsQuery,
      { items: BotGroupEntity[]; total: number }
    >(new FindBotGroupsQuery({ scope, q, page, limit }));
    return this.mapper.toPageResponse(found, page, limit);
  }
}
