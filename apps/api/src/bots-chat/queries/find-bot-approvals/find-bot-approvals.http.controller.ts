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
import type { KeysetPage } from '@oppenheimer/backend-ddd';
import { BOT_APPROVAL_STATUSES, BOT_APPROVALS_PAGE_MAX, type BotId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { BotApprovalEntity } from '../../domain/approvals/bot-approval.entity';
import { BotApprovalPageResponseDto } from '../../dtos/bot-approval.response.dto';
import { BotApprovalResponseMapper } from '../../dtos/bot-approval-response.mapper';
import { FindBotApprovalsQuery } from './find-bot-approvals.query';
import { FindBotApprovalsRequest } from './find-bot-approvals.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class FindBotApprovalsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotApprovalResponseMapper,
  ) {}

  @Get(':id/approvals')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: "A bot's approvals",
    description: `One page of its Needs input cards, newest first, every status unless \`status\` names one: \`?status=pending\` is the one waiting for you (a bot has one at most). A page holds \`limit\` cards (at most ${BOT_APPROVALS_PAGE_MAX}, which is also the default); send \`meta.nextCursor\` back as \`cursor\`, with the same \`status\`, for the next page, until it is null. The walk goes by key, so a card raised or decided between two pages is never read twice.`,
  })
  @ApiQuery({ name: 'status', required: false, enum: BOT_APPROVAL_STATUSES })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: BOT_APPROVALS_PAGE_MAX })
  @ApiQuery({ name: 'cursor', required: false, type: String })
  @ApiResponse({ status: 200, type: BotApprovalPageResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit or a filter is not one it takes, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Query() query: FindBotApprovalsRequest,
  ): Promise<BotApprovalPageResponseDto> {
    const page = await this.queryBus.execute<FindBotApprovalsQuery, KeysetPage<BotApprovalEntity>>(
      new FindBotApprovalsQuery(scope, botId, query.status, query.limit, query.cursor),
    );
    return this.mapper.toPageResponse(page, query.status, query.limit);
  }
}
