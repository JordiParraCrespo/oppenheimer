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
import { BOT_GROUP_CHAT_PAGE_MAX } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { BotGroupChatMapper } from '../../bot-group-chat.mapper';
import { BotGroupChatLinesResponseDto } from '../../dtos/bot-group-chat.response.dto';
import {
  type BotGroupChatLinesPage,
  FindBotGroupChatLinesQuery,
} from './find-bot-group-chat-lines.query';
import { FindBotGroupChatLinesRequest } from './find-bot-group-chat-lines.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bot-group-chats')
export class FindBotGroupChatLinesHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotGroupChatMapper,
  ) {}

  @Get(':id/lines')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: "A group chat's lines",
    description:
      'The newest `limit` (50 by default, at most 100), or those before the line `before`, answered oldest first; with the bots answering now.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    minimum: 1,
    maximum: BOT_GROUP_CHAT_PAGE_MAX,
    description: 'How many lines; 50 when absent.',
  })
  @ApiQuery({
    name: 'before',
    required: false,
    type: String,
    format: 'uuid',
    description:
      'A line of this room, the oldest the reader holds: the page is the lines just older than it.',
  })
  @ApiResponse({ status: 200, type: BotGroupChatLinesResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Group chat not found', code: 'BOTS_054' })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) groupChatId: string,
    @Query() query: FindBotGroupChatLinesRequest,
  ): Promise<BotGroupChatLinesResponseDto> {
    const page = await this.queryBus.execute<FindBotGroupChatLinesQuery, BotGroupChatLinesPage>(
      new FindBotGroupChatLinesQuery({
        scope,
        groupChatId,
        before: query.before ?? null,
        limit: query.limit,
      }),
    );
    return this.mapper.toLinesResponse(page);
  }
}
