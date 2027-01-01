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
import type { BotId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { BotMemoryFactEntity } from '../../domain/memory/bot-memory-fact.entity';
import { factsNamedBy } from '../../domain/memory/memory-save.policy';
import { BotMemoryFactResponseDto } from '../../dtos/bot-memory-fact.response.dto';
import { BotMemoryFactResponseMapper } from '../../dtos/bot-memory-fact-response.mapper';
import { FindBotMemoryQuery } from '../../queries/find-bot-memory/find-bot-memory.query';
import { SaveBotMemoryCommand } from './save-bot-memory.command';
import { SaveBotMemoryRequest } from './save-bot-memory.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class SaveBotMemoryHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: BotMemoryFactResponseMapper,
  ) {}

  @Patch(':id/memory')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: 'Save the lines of a bot’s memory that were edited',
    description:
      'Changes, adds and removes facts together: every one of them, or none. `seenAt` is the `updatedAt` a fact was read at; one changed or forgotten since is a conflict, and so is one that another bot keeps, which is changed on that bot. New words make a fact yours. An added fact brings its own new id, so the same save sent twice adds it once. `after` names the line that one stands under in the document, null for the top. A changed line without it, or whose `after` is not there, stays where it is; an added one goes on top. Facts it does not name stay as they are. Answers the facts it named as they are now, newest first, without the removed ones.',
  })
  @ApiResponse({ status: 200, type: [BotMemoryFactResponseDto] })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({
    status: 409,
    description:
      'Some of the facts were changed or forgotten since they were read, or this bot does not keep them; `factIds` names them',
    code: 'BOTS_057',
  })
  @ApiProblemResponse({
    status: 422,
    description: 'The bot would remember more than it can',
    code: 'BOTS_009',
  })
  @ApiProblemResponse({
    status: 400,
    description: 'Invalid body, or a text that its emoji, which count double, take past the limit',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async save(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Body() body: SaveBotMemoryRequest,
  ): Promise<BotMemoryFactResponseDto[]> {
    await this.commandBus.execute<SaveBotMemoryCommand, BotId>(
      new SaveBotMemoryCommand({ scope, botId, save: body }),
    );
    const facts = await this.queryBus.execute<FindBotMemoryQuery, BotMemoryFactEntity[]>(
      new FindBotMemoryQuery({ scope, botId }),
    );
    const named = new Set(factsNamedBy(body));
    return facts.filter((fact) => named.has(fact.id)).map((fact) => this.mapper.toResponse(fact));
  }
}
