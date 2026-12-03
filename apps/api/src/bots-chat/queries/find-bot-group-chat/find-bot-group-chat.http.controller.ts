import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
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
import { BotGroupChatMapper } from '../../bot-group-chat.mapper';
import type { BotGroupChatEntity } from '../../domain/bot-group-chat.entity';
import { BotGroupChatResponseDto } from '../../dtos/bot-group-chat.response.dto';
import { FindBotGroupChatQuery } from './find-bot-group-chat.query';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bot-group-chats')
export class FindBotGroupChatHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotGroupChatMapper,
  ) {}

  @Get(':id')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({ summary: 'A group chat', description: 'Its name and its bots, in order.' })
  @ApiResponse({ status: 200, type: BotGroupChatResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Group chat not found', code: 'BOTS_054' })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) groupChatId: string,
  ): Promise<BotGroupChatResponseDto> {
    const chat = await this.queryBus.execute<FindBotGroupChatQuery, BotGroupChatEntity>(
      new FindBotGroupChatQuery({ scope, groupChatId }),
    );
    return this.mapper.toResponse(chat);
  }
}
