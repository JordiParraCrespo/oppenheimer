import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import {
  PAGINATION,
  PROJECT_IDS_MAX,
  PROJECT_SLUGS_MAX,
  PROJECTS_PAGE_SIZE,
  PROJECTS_QUERY_MAX,
} from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { ProjectListPage } from '../../database/project.repository.port';
import { ProjectPageResponseDto } from '../../dtos/project.response.dto';
import { ProjectResponseMapper } from '../../dtos/project-response.mapper';
import { FindProjectsQuery } from './find-projects.query';
import { FindProjectsRequest } from './find-projects.request.dto';

@ApiTags('Projects')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('projects')
export class FindProjectsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: ProjectResponseMapper,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Project' })
  @RequireScopes('projects:read')
  @ApiOperation({
    summary: 'One page of the projects in the caller’s workspace',
    description: `Newest first. Archived projects are left out unless asked for. A page holds \`limit\` projects (${PROJECTS_PAGE_SIZE} unless asked, ${PAGINATION.MAX_LIMIT} at most); \`meta.total\` is how many match in all. Send \`meta.nextCursor\` back as \`cursor\`, with the same filters, for the page after, until it is null: the walk goes by key, so a project made or archived between two pages is neither skipped nor read twice.`,
  })
  @ApiQuery({
    name: 'includeArchived',
    required: false,
    enum: ['true', 'false'],
    description:
      'Include retired projects. They are left out by default: a retired project keeps its slug for ever, so the listing would otherwise fill with rows nobody can put work in.',
  })
  @ApiQuery({
    name: 'q',
    required: false,
    type: String,
    description: `Only the projects whose name, or one of whose repositories’ \`owner/repo\`, holds this, case-insensitive and literally (\`%\` and \`_\` match themselves). At most ${PROJECTS_QUERY_MAX} characters.`,
  })
  @ApiQuery({
    name: 'unassigned',
    required: false,
    enum: ['true', 'false'],
    description:
      'With `q`: the term matched the reader’s own label for the Unassigned project, which the API does not know, so keep that project too.',
  })
  @ApiQuery({
    name: 'slugs',
    required: false,
    type: String,
    description: `Only the projects with these slugs, comma-separated, ${PROJECT_SLUGS_MAX} at most; \`unassigned\` also names the workspace’s Unassigned project, whatever its slug. What a view whose address picks projects by slug reads them by.`,
  })
  @ApiQuery({
    name: 'ids',
    required: false,
    type: String,
    description: `Only the projects with these ids, comma-separated, ${PROJECT_IDS_MAX} at most.`,
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: `Projects per page: ${PROJECTS_PAGE_SIZE} unless asked, at most ${PAGINATION.MAX_LIMIT}.`,
  })
  @ApiQuery({
    name: 'cursor',
    required: false,
    type: String,
    description: 'The previous page’s `meta.nextCursor`.',
  })
  @ApiResponse({ status: 200, type: ProjectPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit or a filter is not one it takes, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindProjectsRequest,
  ): Promise<ProjectPageResponseDto> {
    const { limit, cursor, ...filter } = query;
    const page = await this.queryBus.execute<FindProjectsQuery, ProjectListPage>(
      new FindProjectsQuery({ scope, filter, limit, cursor }),
    );
    return this.mapper.toPageResponse(page, limit);
  }
}
