import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { TaskListPage } from '../../database/task.repository.port';
import { ApiTaskListQueries } from '../../decorators/api-task-list-queries.decorator';
import { TaskListPageResponseDto } from '../../dtos/task.response.dto';
import { TaskMapper } from '../../task.mapper';
import { FindTasksQuery } from './find-tasks.query';
import { FindTasksRequest } from './find-tasks.request.dto';

@ApiTags('Tasks')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('tasks')
export class FindTasksHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: TaskMapper,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Task' })
  @RequireScopes('tasks:read')
  @ApiOperation({
    summary: 'One page of the tasks',
    description:
      'In board order: by status, each column by `rank` compared byte by byte. Every filter narrows. `meta.total` is how many match in all; send `meta.nextCursor` back as `cursor`, with the same filters, for the next page, until it is null. The walk goes by column and rank, so a task added or removed between two pages is neither skipped nor read twice.',
  })
  @ApiTaskListQueries()
  @ApiResponse({ status: 200, type: TaskListPageResponseDto })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindTasksRequest,
  ): Promise<TaskListPageResponseDto> {
    const { limit, cursor, status, todoDay, today, timeZone, ...narrowed } = query;
    const todo = todoDay && today && timeZone ? { day: todoDay, today, timeZone } : undefined;
    const page = await this.queryBus.execute<FindTasksQuery, TaskListPage>(
      new FindTasksQuery({ scope, filter: { ...narrowed, statuses: status, todo }, limit, cursor }),
    );
    return this.mapper.toListPageResponse(page, limit);
  }
}
