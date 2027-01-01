import { Body, Controller, Post, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { ProjectId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { ProjectEntity } from '../../domain/project.entity';
import { ProjectResponseDto } from '../../dtos/project.response.dto';
import { ProjectResponseMapper } from '../../dtos/project-response.mapper';
import { FindProjectQuery } from '../../queries/find-project/find-project.query';
import { CreateProjectCommand } from './create-project.command';
import { CreateProjectRequest } from './create-project.request.dto';

@ApiTags('Projects')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('projects')
export class CreateProjectHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: ProjectResponseMapper,
  ) {}

  @Post()
  @Version('1')
  @CheckPolicies({ action: 'create', subject: 'Project' })
  @RequireScopes('projects:write')
  @ApiOperation({
    summary: 'Create a project',
    description:
      'A saved scope: the repositories its sessions usually work on, each with a base branch and whether it is offered by default, plus the host and agent a new session starts with. The defaults are offered, never applied. The slug is derived from the name once and never changes.',
  })
  @ApiResponse({ status: 201, type: ProjectResponseDto })
  @ApiProblemResponse({
    status: 429,
    description: "GitHub's rate limit was reached; try again after Retry-After",
    code: 'GITHUB_015',
  })
  @ApiProblemResponse({
    status: 400,
    description: 'The repository list is not one a project can hold',
    code: 'PROJECTS_006',
  })
  @ApiProblemResponse({ status: 404, description: 'Host not found', code: 'HOSTS_001' })
  @ApiProblemResponse({
    status: 404,
    description: 'The workspace was erased before this answered',
    code: 'PROJECTS_001',
  })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, an invalid body, or a name of only spaces',
    code: ['TENANT_001', 'VALIDATION_FAILED', 'GENERIC.ARGUMENT_NOT_PROVIDED'],
  })
  @ApiProblemResponse({
    status: 409,
    description: 'No address is free for a project of that name',
    code: 'PROJECTS_007',
  })
  @ApiProblemResponse({
    status: 409,
    description: 'The name is the Unassigned project’s, in some locale',
    code: 'PROJECTS_009',
  })
  async create(
    @CurrentAccessScope() scope: AccessScope,
    @Body() body: CreateProjectRequest,
  ): Promise<ProjectResponseDto> {
    const projectId = await this.commandBus.execute<CreateProjectCommand, ProjectId>(
      new CreateProjectCommand({ scope, input: body }),
    );
    const project = await this.queryBus.execute<FindProjectQuery, ProjectEntity>(
      new FindProjectQuery({ scope, projectId }),
    );
    return this.mapper.toResponse(project);
  }
}
