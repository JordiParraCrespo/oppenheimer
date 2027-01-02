import {
  Body,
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
import type { TaskId, UserId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { userActor } from '../../domain/plan-change.types';
import type { TaskEntity } from '../../domain/task.entity';
import { TaskResponseDto } from '../../dtos/task.response.dto';
import { TaskResponseMapper } from '../../dtos/task-response.mapper';
import { FindTaskQuery } from '../../queries/find-task/find-task.query';
import { MoveTaskCommand } from './move-task.command';
import { MoveTaskRequest } from './move-task.request.dto';

@ApiTags('Tasks')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('tasks')
export class MoveTaskHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: TaskResponseMapper,
  ) {}

  @Post(':id/move')
  @Version('1')
  @HttpCode(200)
  @CheckPolicies({ action: 'update', subject: 'Task' })
  @RequireScopes('tasks:write')
  @ApiOperation({
    summary: 'Move a task on the board',
    description:
      'Into `status`, directly after `afterTaskId` (a task of that column), first when it is null, or after the column’s last task with `position: "end"` (and no `afterTaskId`). Only this task’s place changes; the column is never renumbered.',
  })
  @ApiResponse({ status: 200, type: TaskResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Task not found', code: 'TASKS_001' })
  @ApiProblemResponse({ status: 409, description: 'Stale position', code: 'TASKS_006' })
  @ApiProblemResponse({ status: 409, description: 'Changed since it was read', code: 'TASKS_008' })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async move(
    @CurrentAccessScope() scope: AccessScope,
    @CurrentUser('id') userId: UserId,
    @Param('id', ParseUUIDPipe) id: TaskId,
    @Body() body: MoveTaskRequest,
  ): Promise<TaskResponseDto> {
    await this.commandBus.execute(
      new MoveTaskCommand({ scope, actor: userActor(userId), taskId: id, move: body }),
    );
    const task = await this.queryBus.execute<FindTaskQuery, TaskEntity>(
      new FindTaskQuery({ scope, taskId: id }),
    );
    return this.mapper.toResponse(task);
  }
}
