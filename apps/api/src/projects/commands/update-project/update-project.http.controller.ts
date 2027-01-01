import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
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
import { UpdateProjectCommand } from './update-project.command';
import { UpdateProjectRequest } from './update-project.request.dto';

@ApiTags('Projects')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('projects')
export class UpdateProjectHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: ProjectResponseMapper,
  ) {}

  @Patch(':id')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Project' })
  @RequireScopes('projects:write')
  @ApiOperation({
    summary: 'Change a project',
    description:
      'The name, the repositories (replaced as a whole set), and the default host and agent. Absent fields are left as they are and `null` clears a default. The slug is the project’s stable handle and cannot be changed, and the Unassigned project keeps its name. Running sessions are unaffected.',
  })
  @ApiResponse({ status: 200, type: ProjectResponseDto })
  @ApiProblemResponse({
    status: 429,
    description: "GitHub's rate limit was reached; try again after Retry-After",
    code: 'GITHUB_015',
  })
  @ApiProblemResponse({
    status: 400,
    description:
      'The repository list is not one a project can hold, an invalid body, or a name of only spaces',
    code: ['PROJECTS_006', 'VALIDATION_FAILED', 'GENERIC.ARGUMENT_NOT_PROVIDED'],
  })
  @ApiProblemResponse({ status: 404, description: 'Project not found', code: 'PROJECTS_001' })
  @ApiProblemResponse({
    status: 409,
    description: 'The Unassigned project cannot be renamed or archived',
    code: 'PROJECTS_008',
  })
  @ApiProblemResponse({
    status: 409,
    description: 'The name is the Unassigned project’s, in some locale',
    code: 'PROJECTS_009',
  })
  async update(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: ProjectId,
    @Body() body: UpdateProjectRequest,
  ): Promise<ProjectResponseDto> {
    await this.commandBus.execute<UpdateProjectCommand, void>(
      new UpdateProjectCommand({ scope, projectId: id, changes: body }),
    );
    const project = await this.queryBus.execute<FindProjectQuery, ProjectEntity>(
      new FindProjectQuery({ scope, projectId: id }),
    );
    return this.mapper.toResponse(project);
  }
}
