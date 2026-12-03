import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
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
import { FindBotGroupChatQuery } from '../../queries/find-bot-group-chat/find-bot-group-chat.query';
import { UpdateBotGroupChatCommand } from './update-bot-group-chat.command';
import { UpdateBotGroupChatRequest } from './update-bot-group-chat.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bot-group-chats')
export class UpdateBotGroupChatHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: BotGroupChatMapper,
  ) {}

  @Patch(':id')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: 'Rename a group chat, or change who is in it',
    description:
      '`botIds` replaces the members, in their new order. A bot that leaves takes its part of the room with it; the lines stay.',
  })
  @ApiResponse({ status: 200, type: BotGroupChatResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Group chat not found', code: 'BOTS_054' })
  @ApiProblemResponse({
    status: 409,
    description: 'A bot leaving the room is answering there',
    code: 'BOTS_056',
  })
  @ApiProblemResponse({
    status: 422,
    description: 'A bot that is not one of yours',
    code: 'BOTS_055',
  })
  async update(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) groupChatId: string,
    @Body() body: UpdateBotGroupChatRequest,
  ): Promise<BotGroupChatResponseDto> {
    await this.commandBus.execute<UpdateBotGroupChatCommand, string>(
      new UpdateBotGroupChatCommand({ scope, groupChatId, input: body }),
    );
    const chat = await this.queryBus.execute<FindBotGroupChatQuery, BotGroupChatEntity>(
      new FindBotGroupChatQuery({ scope, groupChatId }),
    );
    return this.mapper.toResponse(chat);
  }
}
