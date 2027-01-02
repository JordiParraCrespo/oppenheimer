import {
  Body,
  Controller,
  HttpCode,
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
import type { BotId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentScope } from '../../../auth/decorators/current-scope.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import type { ScopeContext } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import { BotTurnResponseDto } from '../../dtos/bot-turn.response.dto';
import { BotTurnResponseMapper } from '../../dtos/bot-turn-response.mapper';
import { FindBotTurnQuery } from '../../queries/find-bot-turn/find-bot-turn.query';
import { SendBotMessageCommand } from './send-bot-message.command';
import type { SentBotMessage } from './send-bot-message.command-handler';
import { SendBotMessageRequest } from './send-bot-message.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class SendBotMessageHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: BotTurnResponseMapper,
  ) {}

  @Post(':id/messages')
  @Version('1')
  @HttpCode(202)
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: 'Send a bot a message',
    description:
      "A turn, queued on the bot's provider and model as they are now. Words, images uploaded with `POST /bots/:id/attachments` (`attachmentIds`), or both. It runs when the bot's turn before it ends; with `steer`, the turn under way takes it at its next tool call instead (words only; one that turn never reaches runs as its own). Follow it on `GET /bots/:id/stream` and read the result from `GET /bots/:id/conversation`.",
  })
  @ApiResponse({ status: 202, type: BotTurnResponseDto })
  @ApiProblemResponse({
    status: 400,
    description:
      'Nothing to send, too long, too many images or one twice, or an unknown time zone; a command the console runs itself, such as `/usage`; a `/goal` or `/loop` longer than one may be, or a loop interval out of range. An id that is not a UUID is a 400 with no code',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({ status: 404, description: 'Image not found', code: 'BOTS_026' })
  @ApiProblemResponse({
    status: 409,
    description: "The bot's model provider has no key, or the image can no longer be sent",
    code: ['BOTS_013', 'BOTS_027'],
  })
  @ApiProblemResponse({
    status: 422,
    description: "The bot's model does not read images",
    code: 'BOTS_028',
  })
  @ApiProblemResponse({
    status: 503,
    description: 'Model providers are not configured on this server',
    code: 'BOTS_011',
  })
  @ApiProblemResponse({
    status: 404,
    description: 'The turn was removed before it could be read back',
    code: 'BOTS_014',
  })
  async send(
    @CurrentAccessScope() scope: AccessScope,
    @CurrentScope() credential: ScopeContext | null,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Body() body: SendBotMessageRequest,
  ): Promise<BotTurnResponseDto> {
    const sent = await this.commandBus.execute<SendBotMessageCommand, SentBotMessage>(
      new SendBotMessageCommand({
        scope,
        botId,
        content: body.content,
        attachmentIds: body.attachmentIds,
        timeZone: body.timeZone ?? null,
        steer: body.steer,
        // A token's scopes bound what the bot may do for it; a browser session has none.
        credentialScopes: credential ? credential.scopes : null,
      }),
    );
    const turn = await this.queryBus.execute<FindBotTurnQuery, BotTurnEntity>(
      // A steer the running turn already took answers as that turn.
      new FindBotTurnQuery(scope, botId, sent.turnId, sent.messageId),
    );
    return this.mapper.toResponse(turn);
  }
}
