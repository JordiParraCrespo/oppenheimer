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
import type { BotEntity } from '../../domain/bot.entity';
import { BotResponseDto } from '../../dtos/bot.response.dto';
import { BotResponseMapper } from '../../dtos/bot-response.mapper';
import { FindBotQuery } from '../../queries/find-bot/find-bot.query';
import { UpdateBotCommand } from './update-bot.command';
import { UpdateBotRequest } from './update-bot.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class UpdateBotHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: BotResponseMapper,
  ) {}

  @Patch(':id')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: 'Edit a bot',
    description:
      'Profile, home host, model, effort, approval level, learning, and where it sits: a `position` places it at that index in its group, and a new `groupId` with none puts it last there.',
  })
  @ApiResponse({ status: 200, type: BotResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({ status: 404, description: 'Bot group not found', code: 'BOTS_003' })
  @ApiProblemResponse({ status: 404, description: 'Host not found', code: 'HOSTS_001' })
  @ApiProblemResponse({
    status: 422,
    description: 'That model cannot run a bot',
    code: 'BOTS_010',
  })
  @ApiProblemResponse({
    status: 400,
    description: 'Invalid body, or a text that its emoji, which count double, take past the limit',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async update(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Body() body: UpdateBotRequest,
  ): Promise<BotResponseDto> {
    await this.commandBus.execute<UpdateBotCommand, BotId>(
      new UpdateBotCommand({ scope, botId, input: body }),
    );
    const bot = await this.queryBus.execute<FindBotQuery, BotEntity>(
      new FindBotQuery({ scope, botId }),
    );
    return this.mapper.toResponse(bot);
  }
}
