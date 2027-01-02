import { Controller, Get, Query, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentScope } from '../../../auth/decorators/current-scope.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import type { ScopeContext } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery, ListPageRequestDto } from '../../../config/list-page.dto';
import { WorkspaceProblemResponses } from '../../decorators/workspace-problem-responses.decorator';
import type { Workspace } from '../../domain/organization.types';
import { OrganizationResponseMapper } from '../../dtos/organization-response.mapper';
import { WorkspacePageResponseDto } from '../../dtos/workspace.response.dto';
import { ListMyWorkspacesPageQuery } from './list-my-workspaces-page.query';

@ApiTags('Workspaces')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@WorkspaceProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('workspaces')
export class ListMyWorkspacesPageHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('mine/page')
  @Version('1')
  @RequireScopes('workspaces:read')
  @CheckPolicies({ action: 'read', subject: 'Workspace' })
  @ApiOperation({
    summary: "The caller's workspaces, a page at a time",
    description:
      'The ones you are in, across the organizations you are a member of, oldest first. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: WorkspacePageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentUser('id') userId: UserId,
    @CurrentScope() scope: ScopeContext | null,
    @Query() query: ListPageRequestDto,
  ): Promise<WorkspacePageResponseDto> {
    const page = await this.queryBus.execute<ListMyWorkspacesPageQuery, ListPage<Workspace>>(
      new ListMyWorkspacesPageQuery({ userId, resourceScope: scope?.resourceScope, page: query }),
    );
    return OrganizationResponseMapper.toWorkspacePage(page, query.limit);
  }
}
