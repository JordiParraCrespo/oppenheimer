import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { BotId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { BotMessageEntity } from '../../domain/messages/bot-message.entity';
import { BotMessageResponseDto } from '../../dtos/bot-message.response.dto';
import { BotMessageResponseMapper } from '../../dtos/bot-message-response.mapper';
import { FindBotMessageQuery } from '../../queries/find-bot-message/find-bot-message.query';
import { ReactToBotMessageCommand } from './react-to-bot-message.command';
import { ReactToBotMessageRequest } from './react-to-bot-message.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class ReactToBotMessageHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: BotMessageResponseMapper,
  ) {}

  @Put(':id/messages/:messageId/reaction')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: 'React to a message in a bot’s chat',
    description:
      'Sets your reaction to a message of yours or of the bot’s: one emoji, replacing the one before; `null` takes it back. The bot is not woken by it.',
  })
  @ApiResponse({ status: 200, type: BotMessageResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Message not found', code: 'BOTS_044' })
  @ApiProblemResponse({
    status: 422,
    description: 'This message takes no reaction',
    code: 'BOTS_045',
  })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async react(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Param('messageId', new ParseUUIDPipe()) messageId: string,
    @Body() body: ReactToBotMessageRequest,
  ): Promise<BotMessageResponseDto> {
    const reactedId = await this.commandBus.execute<ReactToBotMessageCommand, string>(
      new ReactToBotMessageCommand({ scope, botId, messageId, emoji: body.emoji }),
    );
    const message = await this.queryBus.execute<FindBotMessageQuery, BotMessageEntity>(
      new FindBotMessageQuery(scope, botId, reactedId),
    );
    return this.mapper.toResponse(message);
  }
}
