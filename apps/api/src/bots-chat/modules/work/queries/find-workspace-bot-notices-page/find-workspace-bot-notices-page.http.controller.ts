import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../../../authz/interceptors/access-scope.interceptor';
import type { ListPage } from '../../../../../config/list-page';
import { ApiListPageQuery, ListPageRequestDto } from '../../../../../config/list-page.dto';
import type { NamedBotNotice } from '../../database/bot-notice.repository.port';
import { BotNoticeResponseMapper } from '../../dtos/bot-notice-response.mapper';
import { WorkspaceBotNoticePageResponseDto } from '../../dtos/workspace-bot-notice.response.dto';
import { FindWorkspaceBotNoticesPageQuery } from './find-workspace-bot-notices-page.query';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bot-notices')
export class FindWorkspaceBotNoticesPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotNoticeResponseMapper,
  ) {}

  @Get('page')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: "The workspace's bot notices, a page at a time",
    description:
      "Each bot's latest line to the person, on the bots you may read, newest first. A notice that replaces a bot's last one between two pages goes to the top, above the walk. Send `meta.nextCursor` back as `cursor` until it is null to read every one.",
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: WorkspaceBotNoticePageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: ListPageRequestDto,
  ): Promise<WorkspaceBotNoticePageResponseDto> {
    const page = await this.queryBus.execute<
      FindWorkspaceBotNoticesPageQuery,
      ListPage<NamedBotNotice>
    >(new FindWorkspaceBotNoticesPageQuery({ scope, page: query }));
    return this.mapper.toWorkspacePageResponse(page, query.limit);
  }
}
