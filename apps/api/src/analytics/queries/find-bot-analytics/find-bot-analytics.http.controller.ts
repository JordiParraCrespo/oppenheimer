import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { BOT_ANALYTICS_MAX_DAYS } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { BotAnalyticsResponseDto } from '../../dtos/bot-analytics.response.dto';
import { FindBotAnalyticsQuery } from './find-bot-analytics.query';
import { FindBotAnalyticsRequest } from './find-bot-analytics.request.dto';

@ApiTags('Analytics')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('analytics')
export class FindBotAnalyticsHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('bots')
  @Version('1')
  // It counts every automation's runs, sessions' too, and the artifacts kept,
  // which `bots:read` alone does not grant.
  @CheckPolicies({ action: 'read', subject: 'Bot' }, { action: 'read', subject: 'Automation' })
  @RequireScopes('bots:read', 'automations:read', 'artifacts:read')
  @ApiOperation({
    summary: 'Bot analytics for a range',
    description: `What the bots did from \`from\` to \`to\` (included, at most ${BOT_ANALYTICS_MAX_DAYS} days) in \`timeZone\`, from their ledger, which clearing a chat leaves whole: turns per day by what woke them, how they ended (failed ones by reason), tokens and their cost at API prices, tool calls, the cards they put to you by tool with the share approved and your median and p75 time to decide, goals met, every automation’s runs per day (dispatched, skipped with the reason, failed), the artifacts made that are still kept, and each bot’s figures.`,
  })
  @ApiQuery({ name: 'from', required: true, type: String, format: 'date', example: '2026-11-05' })
  @ApiQuery({ name: 'to', required: true, type: String, format: 'date', example: '2026-12-04' })
  @ApiQuery({ name: 'timeZone', required: true, type: String, example: 'Europe/Madrid' })
  @ApiResponse({ status: 200, type: BotAnalyticsResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid query',
    code: ['TENANT_001', 'VALIDATION_FAILED'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindBotAnalyticsRequest,
  ): Promise<BotAnalyticsResponseDto> {
    return this.queryBus.execute(new FindBotAnalyticsQuery({ scope, range: query }));
  }
}
