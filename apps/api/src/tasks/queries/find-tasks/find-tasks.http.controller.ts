import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { taskListFilterOf } from '../../application/task-list-filter.factory';
import type { TaskListPage } from '../../database/task.repository.port';
import { ApiTaskListQueries } from '../../decorators/api-task-list-queries.decorator';
import { TaskListPageResponseDto } from '../../dtos/task.response.dto';
import { TaskResponseMapper } from '../../dtos/task-response.mapper';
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
    private readonly mapper: TaskResponseMapper,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Task' })
  @RequireScopes('tasks:read')
  @ApiOperation({
    summary: 'One page of the tasks',
    description:
      'In board order: by status, each column by `rank` compared byte by byte. Every filter narrows. `meta.total` is how many match in all; send `meta.nextCursor` back as `cursor`, with the same filters, for the next page, until it is null. The walk goes by column and rank, so a task added or removed between two pages is neither skipped nor read twice. A task moved between two pages is another matter: moved to an earlier column or rank, behind the cursor, that walk skips it (read it again after the change, as the console does on `task.changed`); moved later, it can be read twice, so a walk keeps a task once by its `id`.',
  })
  @ApiTaskListQueries()
  @ApiResponse({ status: 200, type: TaskListPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit or a filter is not one it takes, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindTasksRequest,
  ): Promise<TaskListPageResponseDto> {
    const { limit, cursor, ...narrowing } = query;
    const filter = taskListFilterOf(narrowing);
    const page = await this.queryBus.execute<FindTasksQuery, TaskListPage>(
      new FindTasksQuery({ scope, filter, limit, cursor }),
    );
    return this.mapper.toListPageResponse(page, limit);
  }
}
