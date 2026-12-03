import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentScope } from '../../../auth/decorators/current-scope.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import type { ScopeContext } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { BotGroupChatMapper } from '../../bot-group-chat.mapper';
import { BotGroupChatLinesResponseDto } from '../../dtos/bot-group-chat.response.dto';
import {
  type BotGroupChatLinesPage,
  FindBotGroupChatLinesQuery,
} from '../../queries/find-bot-group-chat-lines/find-bot-group-chat-lines.query';
import { PostBotGroupChatLineCommand } from './post-bot-group-chat-line.command';
import { PostBotGroupChatLineRequest } from './post-bot-group-chat-line.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bot-group-chats')
export class PostBotGroupChatLineHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: BotGroupChatMapper,
  ) {}

  @Post(':id/lines')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: 'Write in a group chat',
    description:
      'The bots in `mentions` answer first, in the room order; the rest read the line and answer only when it is theirs. They answer one at a time. Answers the room as it stands after the line, newest 50 lines.',
  })
  @ApiResponse({ status: 201, type: BotGroupChatLinesResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Group chat not found', code: 'BOTS_054' })
  @ApiProblemResponse({
    status: 422,
    description: 'A mention of a bot not in the room',
    code: 'BOTS_055',
  })
  async post(
    @CurrentAccessScope() scope: AccessScope,
    @CurrentScope() credential: ScopeContext | null,
    @Param('id', new ParseUUIDPipe()) groupChatId: string,
    @Body() body: PostBotGroupChatLineRequest,
  ): Promise<BotGroupChatLinesResponseDto> {
    await this.commandBus.execute<PostBotGroupChatLineCommand, string>(
      new PostBotGroupChatLineCommand({
        scope,
        groupChatId,
        input: body,
        // A token's scopes bound what the bots may do for it; a browser session has none.
        credentialScopes: credential ? credential.scopes : null,
      }),
    );
    const page = await this.queryBus.execute<FindBotGroupChatLinesQuery, BotGroupChatLinesPage>(
      new FindBotGroupChatLinesQuery({ scope, groupChatId, before: null, limit: 50 }),
    );
    return this.mapper.toLinesResponse(page);
  }
}
