import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import {
  MILESTONES_PAGE_SIZE,
  MILESTONES_QUERY_MAX,
  PAGINATION,
  TASK_COLUMN_PROJECTS_MAX,
} from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { MilestoneListPage } from '../../database/milestone.repository.port';
import { MilestonePageResponseDto } from '../../dtos/milestone.response.dto';
import { MilestoneResponseMapper } from '../../dtos/milestone-response.mapper';
import { FindMilestonesQuery } from './find-milestones.query';
import { FindMilestonesRequest } from './find-milestones.request.dto';

@ApiTags('Tasks')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('milestones')
export class FindMilestonesHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: MilestoneResponseMapper,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Task' })
  @RequireScopes('tasks:read')
  @ApiOperation({
    summary: 'One page of the milestones, with their progress',
    description: `Of one project or of the workspace, oldest first. Progress counts the milestone’s tasks. A page holds \`limit\` milestones (${MILESTONES_PAGE_SIZE} unless asked, ${PAGINATION.MAX_LIMIT} at most); \`meta.total\` is how many match in all. Send \`meta.nextCursor\` back as \`cursor\`, with the same filters, for the page after, until it is null.`,
  })
  @ApiQuery({
    name: 'projectId',
    required: false,
    type: String,
    format: 'uuid',
    description: 'Only this project’s milestones.',
  })
  @ApiQuery({
    name: 'projectIds',
    required: false,
    type: String,
    description: `Only these projects’ milestones: a comma-separated list of ids, at most ${TASK_COLUMN_PROJECTS_MAX}.`,
  })
  @ApiQuery({
    name: 'q',
    required: false,
    type: String,
    description: `Only the milestones whose name holds this, case-insensitive and literally (\`%\` and \`_\` match themselves). At most ${MILESTONES_QUERY_MAX} characters.`,
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: `Milestones per page: ${MILESTONES_PAGE_SIZE} unless asked, at most ${PAGINATION.MAX_LIMIT}.`,
  })
  @ApiQuery({
    name: 'cursor',
    required: false,
    type: String,
    description: 'The previous page’s `meta.nextCursor`.',
  })
  @ApiResponse({ status: 200, type: MilestonePageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit or a filter is not one it takes, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindMilestonesRequest,
  ): Promise<MilestonePageResponseDto> {
    const { limit, cursor, ...filter } = query;
    const page = await this.queryBus.execute<FindMilestonesQuery, MilestoneListPage>(
      new FindMilestonesQuery({ scope, filter, limit, cursor }),
    );
    return this.mapper.toPageResponse(page, limit);
  }
}
