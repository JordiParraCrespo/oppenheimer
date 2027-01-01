import { Controller, Get, Param, ParseUUIDPipe, Req, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses } from '@oppenheimer/backend-core';
import type { Request } from 'express';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentScope } from '../../../auth/decorators/current-scope.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { UsesBetterAuthSession } from '../../../auth/decorators/uses-better-auth-session.decorator';
import type { ScopeContext } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { WorkspaceProblemResponses } from '../../decorators/workspace-problem-responses.decorator';
import { WorkspaceMemberResponseDto } from '../../dtos/workspace.response.dto';
import { ListWorkspaceMembersQuery } from './list-workspace-members.query';

@ApiTags('Workspaces')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@WorkspaceProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UsesBetterAuthSession()
@Controller('workspaces')
export class ListWorkspaceMembersHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get(':id/members')
  @Version('1')
  @RequireScopes('workspaces:read')
  @CheckPolicies({ action: 'read', subject: 'Workspace' })
  @ApiOperation({
    summary: 'List members of a workspace',
    description:
      'Who is in the workspace, by user id. Their names and roles are the organization’s, at `GET /v1/organizations/{orgId}/members`.',
  })
  // Bounded: a team's members are among its organization's, at most 100 (membershipLimit)
  @ApiResponse({ status: 200, type: [WorkspaceMemberResponseDto] })
  listMembers(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentScope() scope: ScopeContext | null,
  ): Promise<WorkspaceMemberResponseDto[]> {
    return this.queryBus.execute<ListWorkspaceMembersQuery, WorkspaceMemberResponseDto[]>(
      new ListWorkspaceMembersQuery({
        headers: req.headers,
        workspaceId: id,
        resourceScope: scope?.resourceScope,
      }),
    );
  }
}
