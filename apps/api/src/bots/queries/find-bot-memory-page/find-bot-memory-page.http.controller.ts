import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { BOT_MEMORY_ORDERS, type BotId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery } from '../../../config/list-page.dto';
import type { BotMemoryFactEntity } from '../../domain/memory/bot-memory-fact.entity';
import { BotMemoryFactPageResponseDto } from '../../dtos/bot-memory-fact.response.dto';
import { BotMemoryFactResponseMapper } from '../../dtos/bot-memory-fact-response.mapper';
import { FindBotMemoryPageQuery } from './find-bot-memory-page.query';
import { FindBotMemoryPageRequest } from './find-bot-memory-page.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class FindBotMemoryPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotMemoryFactResponseMapper,
  ) {}

  @Get(':id/memory/page')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: 'Read what a bot remembers, a page at a time',
    description:
      "The bot's own facts, and the facts about its owner that their other bots keep. Send `meta.nextCursor` back as `cursor` until it is null to read every one.",
  })
  @ApiQuery({
    name: 'order',
    required: false,
    enum: BOT_MEMORY_ORDERS,
    description:
      '`newest` first, unless asked. `placed`: as the memory’s document shows them, each line where a person put it. A cursor goes on in the order it was given in.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: BotMemoryFactPageResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Query() query: FindBotMemoryPageRequest,
  ): Promise<BotMemoryFactPageResponseDto> {
    const page = await this.queryBus.execute<FindBotMemoryPageQuery, ListPage<BotMemoryFactEntity>>(
      new FindBotMemoryPageQuery({ scope, botId, order: query.order, page: query }),
    );
    return this.mapper.toPageResponse(page, query);
  }
}
