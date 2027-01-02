import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { BotComputerFileResponse, BotId } from '@oppenheimer/shared';
import { BOT_COMPUTER_FILE_MAX_CHARS } from '@oppenheimer/shared/protocol';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { BotComputerFileResponseDto } from '../../dtos/bot-computer.response.dto';
import { FindBotComputerFileQuery } from './find-bot-computer-file.query';
import { FindBotComputerFileRequest } from './find-bot-computer-file.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class FindBotComputerFileHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get(':id/computer/file')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Read a file of a bot’s home',
    description: `Its first ${BOT_COMPUTER_FILE_MAX_CHARS} characters, read off the bot’s host now; a file that is not text comes back as \`binary\` with no text. A path that leaves the home, a folder and a link pointing out answer \`BOTS_055\`.`,
  })
  @ApiQuery({ name: 'path', required: true, description: 'Relative to the home, `/`-separated' })
  @ApiResponse({ status: 200, type: BotComputerFileResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({ status: 404, description: 'Host not found', code: 'HOSTS_001' })
  @ApiProblemResponse({ status: 404, description: 'No such file', code: 'BOTS_055' })
  @ApiProblemResponse({ status: 503, description: 'The host could not be read', code: 'BOTS_056' })
  @ApiProblemResponse({ status: 429, description: 'Rate limit reached', code: 'RATE_001' })
  @ApiProblemResponse({ status: 400, description: 'Invalid query', code: 'VALIDATION_FAILED' })
  async read(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Query() query: FindBotComputerFileRequest,
  ): Promise<BotComputerFileResponseDto> {
    return this.queryBus.execute<FindBotComputerFileQuery, BotComputerFileResponse>(
      new FindBotComputerFileQuery({ scope, botId, path: query.path }),
    );
  }
}
