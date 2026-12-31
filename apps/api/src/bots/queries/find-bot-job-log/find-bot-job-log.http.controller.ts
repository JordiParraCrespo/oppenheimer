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
import type { BotComputerFileResponse, BotId } from '@oppenheimer/shared';
import { BOT_COMPUTER_FILE_MAX_CHARS } from '@oppenheimer/shared/protocol';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { BotComputerFileResponseDto } from '../../dtos/bot-computer.response.dto';
import { FindBotJobLogQuery } from './find-bot-job-log.query';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class FindBotJobLogHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get(':id/computer/jobs/:jobId/log')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Read a bot job’s log',
    description: `Its last ${BOT_COMPUTER_FILE_MAX_CHARS} characters, read off the bot’s host now.`,
  })
  @ApiResponse({ status: 200, type: BotComputerFileResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({ status: 404, description: 'Host not found', code: 'HOSTS_001' })
  @ApiProblemResponse({ status: 404, description: 'No such job', code: 'BOTS_055' })
  @ApiProblemResponse({ status: 503, description: 'The host could not be read', code: 'BOTS_056' })
  @ApiProblemResponse({ status: 429, description: 'Rate limit reached', code: 'RATE_001' })
  async read(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Param('jobId') jobId: string,
  ): Promise<BotComputerFileResponseDto> {
    return this.queryBus.execute<FindBotJobLogQuery, BotComputerFileResponse>(
      new FindBotJobLogQuery({ scope, botId, jobId }),
    );
  }
}
