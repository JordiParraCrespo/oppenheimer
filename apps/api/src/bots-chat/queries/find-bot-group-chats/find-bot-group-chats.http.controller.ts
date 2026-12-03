import { Controller, Get, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { BotGroupChatMapper } from '../../bot-group-chat.mapper';
import type { BotGroupChatEntity } from '../../domain/bot-group-chat.entity';
import { BotGroupChatListResponseDto } from '../../dtos/bot-group-chat.response.dto';
import { FindBotGroupChatsQuery } from './find-bot-group-chats.query';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bot-group-chats')
export class FindBotGroupChatsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotGroupChatMapper,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: 'Your group chats',
    description: 'The 200 with the latest lines, newest first, each with its bots in order.',
  })
  @ApiResponse({ status: 200, type: BotGroupChatListResponseDto })
  async find(@CurrentAccessScope() scope: AccessScope): Promise<BotGroupChatListResponseDto> {
    const chats = await this.queryBus.execute<FindBotGroupChatsQuery, BotGroupChatEntity[]>(
      new FindBotGroupChatsQuery({ scope }),
    );
    return this.mapper.toListResponse(chats);
  }
}
