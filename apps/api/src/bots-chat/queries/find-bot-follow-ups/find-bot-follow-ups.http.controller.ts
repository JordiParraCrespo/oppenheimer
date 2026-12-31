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
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { BOT_FOLLOW_UP_STATUSES, BOT_FOLLOW_UPS_PAGE_MAX, type BotId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { BotFollowUpPage } from '../../database/bot-follow-up.repository.port';
import { BotFollowUpPageResponseDto } from '../../dtos/bot-follow-up.response.dto';
import { BotFollowUpResponseMapper } from '../../dtos/bot-follow-up-response.mapper';
import { FindBotFollowUpsQuery } from './find-bot-follow-ups.query';
import { FindBotFollowUpsRequest } from './find-bot-follow-ups.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class FindBotFollowUpsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotFollowUpResponseMapper,
  ) {}

  @Get(':id/follow-ups')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: "A bot's follow-ups",
    description: `What the bot promised to check back on, one page at a time, newest first: every status unless \`status\` names one (\`?status=active\` is what it still watches). Each carries its status, the last state a check verified and when the next check is due; \`meta.total\` counts the follow-ups in that status. A page holds \`limit\` follow-ups (at most ${BOT_FOLLOW_UPS_PAGE_MAX}, which is also the default); send \`meta.nextCursor\` back as \`cursor\`, with the same \`status\`, for the next page, until it is null.`,
  })
  @ApiQuery({ name: 'status', required: false, enum: BOT_FOLLOW_UP_STATUSES })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: BOT_FOLLOW_UPS_PAGE_MAX })
  @ApiQuery({ name: 'cursor', required: false, type: String })
  @ApiResponse({ status: 200, type: BotFollowUpPageResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit or a filter is not one it takes, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Query() query: FindBotFollowUpsRequest,
  ): Promise<BotFollowUpPageResponseDto> {
    const page = await this.queryBus.execute<FindBotFollowUpsQuery, BotFollowUpPage>(
      new FindBotFollowUpsQuery(scope, botId, query.status, query.limit, query.cursor),
    );
    return this.mapper.toPageResponse(page, query.status, query.limit);
  }
}
