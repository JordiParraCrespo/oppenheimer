import { Body, Controller, Post, UseGuards, UseInterceptors, Version } from '@nestjs/common';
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
import { CreateBotGroupChatCommand } from './create-bot-group-chat.command';
import { CreateBotGroupChatRequest } from './create-bot-group-chat.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bot-group-chats')
export class CreateBotGroupChatHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: BotGroupChatMapper,
  ) {}

  @Post()
  @Version('1')
  @CheckPolicies({ action: 'create', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: 'Start a group chat with several bots',
    description:
      'A room with 2 to 8 of your own bots, who answer in the order given. Each reads what was said since it last spoke and answers, or keeps out; a bot named in a line always answers.',
  })
  @ApiResponse({ status: 201, type: BotGroupChatResponseDto })
  @ApiProblemResponse({ status: 400, description: 'No active workspace', code: 'TENANT_001' })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({
    status: 422,
    description: 'A bot that is not one of yours',
    code: 'BOTS_055',
  })
  async create(
    @CurrentAccessScope() scope: AccessScope,
    @Body() body: CreateBotGroupChatRequest,
  ): Promise<BotGroupChatResponseDto> {
    const groupChatId = await this.commandBus.execute<CreateBotGroupChatCommand, string>(
      new CreateBotGroupChatCommand({ scope, input: body }),
    );
    const chat = await this.queryBus.execute<FindBotGroupChatQuery, BotGroupChatEntity>(
      new FindBotGroupChatQuery({ scope, groupChatId }),
    );
    return this.mapper.toResponse(chat);
  }
}
