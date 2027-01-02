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
import type { BotListPage } from '../../database/bot.repository.port';
import { BotPageResponseDto } from '../../dtos/bot-page.response.dto';
import { BotResponseMapper } from '../../dtos/bot-response.mapper';
import { FindBotsQuery } from './find-bots.query';
import { FindBotsRequest } from './find-bots.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class FindBotsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotResponseMapper,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: 'One page of the workspace’s bots',
    description:
      'In the Employees order: the groups by position, then Ungrouped; by position in each. Paged by number, as a reorder can move a bot between pages: a reader that walks them skips a bot it already has.',
  })
  @ApiQuery({
    name: 'q',
    required: false,
    type: String,
    description: `Only the bots whose name holds this, case-insensitive and literally (\`%\` and \`_\` match themselves). At most ${BOTS_QUERY_MAX} characters.`,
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
    description: `Bots per page: ${BOTS_PAGE_SIZE} unless asked, at most ${PAGINATION.MAX_LIMIT}.`,
  })
  @ApiResponse({ status: 200, type: BotPageResponseDto })
  @ApiProblemResponse({ status: 400, description: 'Invalid query', code: 'VALIDATION_FAILED' })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindBotsRequest,
  ): Promise<BotPageResponseDto> {
    const { q, page, limit } = query;
    const found = await this.queryBus.execute<FindBotsQuery, BotListPage>(
      new FindBotsQuery({ scope, filter: { q }, page, limit }),
    );
    return this.mapper.toPageResponse(found, page, limit);
  }
}
