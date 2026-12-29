import { Controller, Get, Param, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import {
  TASK_COLUMN_PAGE_DEFAULT,
  TASK_COLUMN_PAGE_MAX,
  TASK_COLUMN_PROJECTS_MAX,
  TASK_STATUSES,
  type TaskStatus,
  taskStatusSchema,
} from '@oppenheimer/shared';
import { ZodValidationPipe } from 'nestjs-zod';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { TaskColumnPage } from '../../database/task.repository.port';
import { TaskColumnPageResponseDto } from '../../dtos/task.response.dto';
import { TaskResponseMapper } from '../../dtos/task-response.mapper';
import { FindTaskColumnQuery } from './find-task-column.query';
import { FindTaskColumnRequest } from './find-task-column.request.dto';

@ApiTags('Tasks')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('plan')
export class FindTaskColumnHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: TaskResponseMapper,
  ) {}

  @Get('columns/:status')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Task' })
  @RequireScopes('tasks:read')
  @ApiOperation({
    summary: 'One page of a board column',
    description: `The tasks in one status, in board order (\`rank\` compared byte by byte), narrowed as the board is: to some projects, to a milestone, or both. A page holds \`limit\` tasks (${TASK_COLUMN_PAGE_DEFAULT} unless asked, at most ${TASK_COLUMN_PAGE_MAX}); \`meta.total\` is how many the whole column holds under the same filters. Send \`meta.nextCursor\` back as \`cursor\`, for the same column, for the next page, until it is null. The walk goes by rank, so a task moved, added or removed between two pages is neither skipped nor read twice.`,
  })
  @ApiParam({ name: 'status', enum: TASK_STATUSES })
  @ApiQuery({
    name: 'projectIds',
    required: false,
    type: String,
    description: `Only these projects’ tasks: ids separated by commas, at most ${TASK_COLUMN_PROJECTS_MAX}. Absent is every project.`,
  })
  @ApiQuery({
    name: 'milestoneId',
    required: false,
    type: String,
    format: 'uuid',
    description: 'Only this milestone’s tasks.',
  })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: TASK_COLUMN_PAGE_DEFAULT })
  @ApiQuery({ name: 'cursor', required: false, type: String })
  @ApiResponse({ status: 200, type: TaskColumnPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'Not a status, a filter out of bounds, or a cursor this column did not issue',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async findColumn(
    @CurrentAccessScope() scope: AccessScope,
    @Param('status', new ZodValidationPipe(taskStatusSchema)) status: TaskStatus,
    @Query() query: FindTaskColumnRequest,
  ): Promise<TaskColumnPageResponseDto> {
    const page = await this.queryBus.execute<FindTaskColumnQuery, TaskColumnPage>(
      new FindTaskColumnQuery({
        scope,
        status,
        filter: { projectIds: query.projectIds, milestoneId: query.milestoneId },
        limit: query.limit,
        cursor: query.cursor,
      }),
    );
    return this.mapper.toColumnPageResponse(page, status, query.limit);
  }
}
