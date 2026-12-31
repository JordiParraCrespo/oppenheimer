import { Controller, Get, Query, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { isOrganizationAllowed, type OrganizationId, type UserId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentScope } from '../../../auth/decorators/current-scope.decorator';
import { CurrentSession } from '../../../auth/decorators/current-session.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import type { ScopeContext } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery, ListPageRequestDto } from '../../../config/list-page.dto';
import { OrganizationProblemResponses } from '../../decorators/organization-problem-responses.decorator';
import type { Organization } from '../../domain/organization.types';
import { OrganizationPageResponseDto } from '../../dtos/organization.response.dto';
import { OrganizationResponseMapper } from '../../dtos/organization-response.mapper';
import { ListOrganizationsPageQuery } from './list-organizations-page.query';

@ApiTags('Organizations')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@OrganizationProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('organizations')
export class ListOrganizationsPageHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('page')
  @Version('1')
  @RequireScopes('organizations:read')
  @CheckPolicies({ action: 'read', subject: 'Organization' })
  @ApiOperation({
    summary: "The caller's organizations, a page at a time",
    description:
      'Oldest first; `meta.activeOrganizationId` names the one the session has selected. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: OrganizationPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentUser('id') userId: UserId,
    @CurrentScope() scope: ScopeContext | null,
    @CurrentSession('activeOrganizationId') activeOrganizationId: OrganizationId | null | undefined,
    @Query() query: ListPageRequestDto,
  ): Promise<OrganizationPageResponseDto> {
    const page = await this.queryBus.execute<ListOrganizationsPageQuery, ListPage<Organization>>(
      new ListOrganizationsPageQuery({ userId, resourceScope: scope?.resourceScope, page: query }),
    );
    return OrganizationResponseMapper.toOrganizationPage(
      page,
      query.limit,
      activeOrganizationId && isOrganizationAllowed(scope?.resourceScope, activeOrganizationId)
        ? activeOrganizationId
        : null,
    );
  }
}
