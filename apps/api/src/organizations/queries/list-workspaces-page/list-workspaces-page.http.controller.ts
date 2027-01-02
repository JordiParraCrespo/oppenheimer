import { Controller, Get, Query, Req, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { OrganizationScoped } from '../../../auth/decorators/organization-scoped.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import {
  type TenantRequest,
  tenantOrganizationIdOf,
} from '../../../auth/domain/request-tenant.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery, ListPageRequestDto } from '../../../config/list-page.dto';
import { WorkspaceProblemResponses } from '../../decorators/workspace-problem-responses.decorator';
import type { Workspace } from '../../domain/organization.types';
import { OrganizationResponseMapper } from '../../dtos/organization-response.mapper';
import { WorkspacePageResponseDto } from '../../dtos/workspace.response.dto';
import { ListWorkspacesPageQuery } from './list-workspaces-page.query';

@ApiTags('Workspaces')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@WorkspaceProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('workspaces')
export class ListWorkspacesPageHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('page')
  @Version('1')
  @RequireScopes('workspaces:read')
  @OrganizationScoped('organizationId', 'query')
  @CheckPolicies({ action: 'read', subject: 'Workspace' })
  @ApiOperation({
    summary: "An organization's workspaces, a page at a time",
    description:
      'Oldest first; the active organization’s unless `organizationId` names another. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiQuery({ name: 'organizationId', required: false, type: String })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: WorkspacePageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description:
      'No active workspace, the organization id is not a UUID, the limit is out of range, or this list issued no such cursor',
    code: ['TENANT_001', 'AUTHZ_003', 'VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @Req() request: TenantRequest,
    @CurrentUser('id') userId: UserId,
    @Query() query: ListPageRequestDto,
  ): Promise<WorkspacePageResponseDto> {
    const page = await this.queryBus.execute<ListWorkspacesPageQuery, ListPage<Workspace>>(
      new ListWorkspacesPageQuery({
        organizationId: tenantOrganizationIdOf(request),
        userId,
        page: query,
      }),
    );
    return OrganizationResponseMapper.toWorkspacePage(page, query.limit);
  }
}
