import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { OrganizationScoped } from '../../../auth/decorators/organization-scoped.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery, ListPageRequestDto } from '../../../config/list-page.dto';
import { OrganizationInvitationProblemResponses } from '../../decorators/invitation-problem-responses.decorator';
import type { Invitation } from '../../domain/invitation.types';
import { InvitationPageResponseDto } from '../../dtos/organization.response.dto';
import { OrganizationResponseMapper } from '../../dtos/organization-response.mapper';
import { ListOrganizationInvitationsPageQuery } from './list-organization-invitations-page.query';

@ApiTags('Organization invitations')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@OrganizationInvitationProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('organizations')
export class ListOrganizationInvitationsPageHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get(':orgId/invitations/page')
  @Version('1')
  @RequireScopes('invitations:read')
  @OrganizationScoped('orgId')
  @CheckPolicies({ action: 'read', subject: 'Invitation' })
  @ApiOperation({
    summary: 'An organization’s pending invitations, a page at a time',
    description:
      'Newest first. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: InvitationPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description:
      'The organization id is not a UUID, the limit is out of range, or this list issued no such cursor',
    code: ['AUTHZ_003', 'VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  @ApiProblemResponse({
    status: 403,
    description: 'The caller is not a member of the organization',
    code: 'ORG_003',
  })
  async find(
    @Param('orgId', ParseUUIDPipe) organizationId: OrganizationId,
    @CurrentUser('id') userId: UserId,
    @Query() query: ListPageRequestDto,
  ): Promise<InvitationPageResponseDto> {
    const page = await this.queryBus.execute<
      ListOrganizationInvitationsPageQuery,
      ListPage<Invitation>
    >(new ListOrganizationInvitationsPageQuery({ organizationId, userId, page: query }));
    return OrganizationResponseMapper.toInvitationPage(page, query.limit);
  }
}
