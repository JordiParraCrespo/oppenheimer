import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { BOT_APPROVAL_STATUSES } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery } from '../../../config/list-page.dto';
import type { NamedBotApproval } from '../../database/bot-approval.repository.port';
import { BotApprovalResponseMapper } from '../../dtos/bot-approval-response.mapper';
import { WorkspaceBotApprovalPageResponseDto } from '../../dtos/workspace-bot-approval.response.dto';
import { FindWorkspaceBotApprovalsPageQuery } from './find-workspace-bot-approvals-page.query';
import { FindWorkspaceBotApprovalsPageRequest } from './find-workspace-bot-approvals-page.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bot-approvals')
export class FindWorkspaceBotApprovalsPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotApprovalResponseMapper,
  ) {}

  @Get('page')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: "The workspace's bot approvals, a page at a time",
    description:
      "Every bot's Needs input cards in one status (`pending` unless asked), newest first, with the bot's name; a history is read to its first card. Send `meta.nextCursor` back as `cursor` until it is null to read every one.",
  })
  @ApiQuery({ name: 'status', required: false, enum: BOT_APPROVAL_STATUSES })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: WorkspaceBotApprovalPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit or a filter is not one it takes, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindWorkspaceBotApprovalsPageRequest,
  ): Promise<WorkspaceBotApprovalPageResponseDto> {
    const page = await this.queryBus.execute<
      FindWorkspaceBotApprovalsPageQuery,
      ListPage<NamedBotApproval>
    >(new FindWorkspaceBotApprovalsPageQuery({ scope, status: query.status, page: query }));
    return this.mapper.toWorkspacePageResponse(page, query.status, query.limit);
  }
}
