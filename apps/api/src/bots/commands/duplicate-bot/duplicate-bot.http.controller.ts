import {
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
import { DuplicateBotCommand } from './duplicate-bot.command';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class DuplicateBotHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: BotResponseMapper,
  ) {}

  @Post(':id/duplicate')
  @Version('1')
  @CheckPolicies({ action: 'create', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: 'Duplicate a bot',
    description:
      'A new bot set up as this one is, right after it in its group, its name numbered ("Feynman 2"): the description, face, home host (while you may still use it), model, approval level, sections, soul, instructions, skills, and its tool settings and approval rules. Its chat, memory, routines, "always allow" grants for one subject and channels are not copied.',
  })
  @ApiResponse({ status: 201, type: BotResponseDto })
  @ApiProblemResponse({ status: 400, description: 'No active workspace', code: 'TENANT_001' })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({ status: 404, description: 'Bot group not found', code: 'BOTS_003' })
  async duplicate(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) sourceId: BotId,
  ): Promise<BotResponseDto> {
    const botId = await this.commandBus.execute<DuplicateBotCommand, BotId>(
      new DuplicateBotCommand({ scope, botId: sourceId }),
    );
    const bot = await this.queryBus.execute<FindBotQuery, BotEntity>(
      new FindBotQuery({ scope, botId }),
    );
    return this.mapper.toResponse(bot);
  }
}
