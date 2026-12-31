import {
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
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
import { RestoreProjectCommand, type RestoreProjectResult } from './restore-project.command';

@ApiTags('Projects')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('projects')
export class RestoreProjectHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: ProjectResponseMapper,
  ) {}

  @Post(':id/restore')
  @Version('1')
  @HttpCode(200)
  // `update Project`, as the archive it undoes: see `ProjectResource`.
  @CheckPolicies({ action: 'update', subject: 'Project' })
  @RequireScopes('projects:write')
  @ApiOperation({
    summary: 'Restore an archived project',
    description:
      'Brings an archived project back with its slug, so sessions can be started in it again. Restoring an active project changes nothing. The automations its archive paused stay paused.',
  })
  @ApiResponse({ status: 200, type: ProjectResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Project not found', code: 'PROJECTS_001' })
  async restore(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: ProjectId,
  ): Promise<ProjectResponseDto> {
    await this.commandBus.execute<RestoreProjectCommand, RestoreProjectResult>(
      new RestoreProjectCommand({ scope, projectId: id }),
    );
    const project = await this.queryBus.execute<FindProjectQuery, ProjectEntity>(
      new FindProjectQuery({ scope, projectId: id }),
    );
    return this.mapper.toResponse(project);
  }
}
