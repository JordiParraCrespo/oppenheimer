import { Body, Controller, Post, Req, UseGuards, Version } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { Request } from 'express';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { OrganizationScoped } from '../../../auth/decorators/organization-scoped.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { UsesBetterAuthSession } from '../../../auth/decorators/uses-better-auth-session.decorator';
import {
  type TenantRequest,
  tenantOrganizationIdOf,
} from '../../../auth/domain/request-tenant.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { WorkspaceProblemResponses } from '../../decorators/workspace-problem-responses.decorator';
import { WorkspaceResponseDto } from '../../dtos/workspace.response.dto';
import { FindWorkspaceQuery } from '../../queries/find-workspace/find-workspace.query';
import { CreateWorkspaceCommand } from './create-workspace.command';
import { CreateWorkspaceRequest } from './create-workspace.request.dto';

@ApiTags('Workspaces')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@WorkspaceProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UsesBetterAuthSession()
@Controller('workspaces')
export class CreateWorkspaceHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post()
  @Version('1')
  @RequireScopes('workspaces:write')
  @OrganizationScoped('organizationId', 'body')
  @CheckPolicies({ action: 'create', subject: 'Workspace' })
  @ApiOperation({
    summary: 'Create a workspace',
    description:
      'In the organization that `organizationId` names, or in the active one without it. Nobody is added to it, the caller included.',
  })
  @ApiResponse({ status: 201, type: WorkspaceResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'Invalid body, or neither the body nor the session names an organization',
    code: ['VALIDATION_FAILED', 'TENANT_001', 'ORG_015'],
  })
  async create(
    @Req() req: Request & TenantRequest,
    @Body() body: CreateWorkspaceRequest,
  ): Promise<WorkspaceResponseDto> {
    const workspaceId = await this.commandBus.execute<CreateWorkspaceCommand, AggregateID>(
      new CreateWorkspaceCommand({
        headers: req.headers,
        name: body.name,
        organizationId: tenantOrganizationIdOf(req),
      }),
    );
    return this.queryBus.execute<FindWorkspaceQuery, WorkspaceResponseDto>(
      new FindWorkspaceQuery({ workspaceId }),
    );
  }
}
