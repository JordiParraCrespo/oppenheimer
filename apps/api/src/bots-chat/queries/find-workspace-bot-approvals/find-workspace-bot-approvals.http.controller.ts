import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { BOT_APPROVAL_STATUSES, WORKSPACE_BOT_APPROVALS_MAX } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { BotApprovalResponseMapper } from '../../dtos/bot-approval-response.mapper';
import { WorkspaceBotApprovalResponseDto } from '../../dtos/workspace-bot-approval.response.dto';
import {
  FindWorkspaceBotApprovalsQuery,
  type WorkspaceBotApproval,
} from './find-workspace-bot-approvals.query';
import { FindWorkspaceBotApprovalsRequest } from './find-workspace-bot-approvals.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bot-approvals')
export class FindWorkspaceBotApprovalsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotApprovalResponseMapper,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: "The workspace's bot approvals",
    description: `Every bot's Needs input cards in one status, newest first, with the bot's name. \`pending\` (the default) is what waits for you: every one, since a bot holds one at most. Any other status is a history: the newest ${WORKSPACE_BOT_APPROVALS_MAX}.`,
  })
  @ApiQuery({ name: 'status', required: false, enum: BOT_APPROVAL_STATUSES })
  @ApiResponse({ status: 200, type: WorkspaceBotApprovalResponseDto, isArray: true })
  @ApiProblemResponse({ status: 400, description: 'Invalid query', code: 'VALIDATION_FAILED' })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindWorkspaceBotApprovalsRequest,
  ): Promise<WorkspaceBotApprovalResponseDto[]> {
    const found = await this.queryBus.execute<
      FindWorkspaceBotApprovalsQuery,
      WorkspaceBotApproval[]
    >(new FindWorkspaceBotApprovalsQuery(scope, query.status));
    return found.map(({ approval, botName }) => this.mapper.toWorkspaceResponse(approval, botName));
  }
}
