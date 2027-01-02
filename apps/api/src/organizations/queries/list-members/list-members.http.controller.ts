import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { OrganizationId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { OrganizationScoped } from '../../../auth/decorators/organization-scoped.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { MemberProblemResponses } from '../../decorators/member-problem-responses.decorator';
import { MemberResponseDto } from '../../dtos/organization.response.dto';
import { ListMembersQuery } from './list-members.query';
import { ListMembersRequest } from './list-members.request.dto';

@ApiTags('Organization members')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@MemberProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('organizations')
export class ListMembersHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get(':orgId/members')
  @Version('1')
  @RequireScopes('members:read')
  @OrganizationScoped('orgId')
  @CheckPolicies({ action: 'read', subject: 'Member' })
  @ApiOperation({
    summary: 'List members of an organization',
    description:
      'Each member with their role in the organization and the account behind it. An organization holds 100 members at most.',
  })
  @ApiQuery({
    name: 'search',
    required: false,
    type: String,
    description: 'Filter by member name, email, organization role or assigned role name',
  })
  @ApiQuery({
    name: 'roleIds',
    required: false,
    isArray: true,
    type: String,
    format: 'uuid',
    description:
      'Role facet: keep members holding any of these assigned roles; repeat the parameter to select several',
  })
  // Bounded: Better Auth's membershipLimit, 100 members per organization
  @ApiResponse({ status: 200, type: [MemberResponseDto] })
  @ApiProblemResponse({ status: 400, description: 'Invalid query', code: 'VALIDATION_FAILED' })
  list(
    @Param('orgId', ParseUUIDPipe) orgId: OrganizationId,
    @Query() query: ListMembersRequest,
  ): Promise<MemberResponseDto[]> {
    return this.queryBus.execute<ListMembersQuery, MemberResponseDto[]>(
      new ListMembersQuery({
        organizationId: orgId,
        search: query.search,
        roleIds: query.roleIds,
      }),
    );
  }
}
