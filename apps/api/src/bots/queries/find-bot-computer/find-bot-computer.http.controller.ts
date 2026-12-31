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
import { Throttle } from '@nestjs/throttler';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { BotComputerResponse, BotId } from '@oppenheimer/shared';
import { BOT_COMPUTER_ENTRIES_MAX, BOT_COMPUTER_JOBS_MAX } from '@oppenheimer/shared/protocol';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { BotComputerResponseDto } from '../../dtos/bot-computer.response.dto';
import { FindBotComputerQuery } from './find-bot-computer.query';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class FindBotComputerHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get(':id/computer')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  // A walk of the bot's home on somebody's machine each time.
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: "Read a bot's computer",
    description: `What the bot keeps in its home on its host (its files and folders, but its \`.noindex\` folders (scratch, installed environments), hidden ones and \`node_modules\`, \`venv\` and \`__pycache__\`; a pipe or a socket, a name that is not UTF-8 and a path past 1,023 bytes are left out too; at most ${BOT_COMPUTER_ENTRIES_MAX}, depth first) and the jobs it started there (at most ${BOT_COMPUTER_JOBS_MAX}, newest first), asked of the host now. Nothing is cached. A host that cannot be asked is a \`state\`, not an error.`,
  })
  @ApiResponse({ status: 200, type: BotComputerResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({ status: 404, description: 'Host not found', code: 'HOSTS_001' })
  @ApiProblemResponse({ status: 503, description: 'The host did not answer', code: 'BOTS_056' })
  @ApiProblemResponse({ status: 429, description: 'Rate limit reached', code: 'RATE_001' })
  async read(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
  ): Promise<BotComputerResponseDto> {
    return this.queryBus.execute<FindBotComputerQuery, BotComputerResponse>(
      new FindBotComputerQuery({ scope, botId }),
    );
  }
}
