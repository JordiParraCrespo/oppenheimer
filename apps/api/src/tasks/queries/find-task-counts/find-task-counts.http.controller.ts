import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { TASK_COLUMN_PROJECTS_MAX } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { TaskCounts } from '../../database/task.repository.port';
import { TaskCountsResponseDto } from '../../dtos/task.response.dto';
import { FindTaskCountsQuery } from './find-task-counts.query';
import { FindTaskCountsRequest } from './find-task-counts.request.dto';

@ApiTags('Tasks')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('plan')
export class FindTaskCountsHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('counts')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Task' })
  @RequireScopes('tasks:read')
  @ApiOperation({
    summary: 'The board’s counts',
    description:
      'How many tasks are open, in progress, done and overdue, narrowed as the board is: to some projects, to a milestone, or both. A task is overdue when it is open and due before `today`, the reader’s own day, so the count turns at the reader’s midnight. The column totals of `GET /plan/columns/{status}` add up to `open` + `done` under the same filters.',
  })
  @ApiQuery({
    name: 'projectIds',
    required: false,
    type: String,
    description: `Only these projects’ tasks: ids separated by commas, at most ${TASK_COLUMN_PROJECTS_MAX}. Absent is every project.`,
  })
  @ApiQuery({ name: 'milestoneId', required: false, type: String, format: 'uuid' })
  @ApiQuery({ name: 'today', required: true, type: String, format: 'date', example: '2026-12-19' })
  @ApiResponse({ status: 200, type: TaskCountsResponseDto })
  @ApiProblemResponse({ status: 400, description: 'Invalid query', code: 'VALIDATION_FAILED' })
  findCounts(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindTaskCountsRequest,
  ): Promise<TaskCountsResponseDto> {
    return this.queryBus.execute<FindTaskCountsQuery, TaskCounts>(
      new FindTaskCountsQuery({
        scope,
        filter: { projectIds: query.projectIds, milestoneId: query.milestoneId },
        today: query.today,
      }),
    );
  }
}
